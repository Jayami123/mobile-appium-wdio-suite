import { strict as assert } from "node:assert";
import { BW } from "../../../../src/mobile/bitwarden/screens.js";
import { auditMask, maskHolds, type MaskAudit } from "../../../../src/mobile/bitwarden/mask-audit.js";
import { sentinel } from "../../../../src/mobile/bitwarden/sentinel.js";
import { textContains } from "../../../../src/mobile/bitwarden/flows.js";
import { makeEnv, sweepSeeded } from "../../support.js";
import { noter, pause, runDir, saveDump } from "../support.js";

/**
 * TEMPORARY DISCOVERY, job p3-bw-l3-disc-a (suite bw-l3-disc-a). Record only, never counted.
 * Groundwork for P3-BW-LEAK-001 (plan D2): the unlock screen with the master password typed, the item view masked, the
 * edit screen, and the item view after Show (the control that proves the audit sees a secret).
 *
 * Only the password is seeded (the sentinel password on a login). The hidden custom field and the TOTP seed are NOT seeded
 * here: the cipher helper takes no fields, and a field helper is a round 2 item, so those rows are reported as not run.
 * Every selector is one already proven in the lane 1 and lane 2 specs or in their dumps (screens.ts): the lock overflow, the
 * unlock field and button, the item row, the item view title, Show. The edit control (EditItemButton) is the one lane 1 RACE-001
 * uses; the page source of its screen is recorded here and is what settles it.
 */

const caseId = "P3-BW-LEAK-001";
const env = makeEnv();
const { flows, seed } = env;
const dir = runDir("d2-leak-001");
const note = noter(dir);
const name = sentinel(env.runId, "leak001", "name");
const user = sentinel(env.runId, "leak001", "user");
const pw = sentinel(env.runId, "leak001", "pw");

function report(label: string, audit: MaskAudit): void {
  note(
    `${label}: nodes ${String(audit.nodes)}, password nodes ${String(audit.passwordNodes)}, text hits ${String(audit.textHits)}, content-desc hits ${String(audit.contentDescHits)}, hint hits ${String(audit.hintHits)}, length hits ${String(audit.lengthHits)}, masked ${String(maskHolds(audit))}`,
  );
}

void describe(`${caseId} discovery d2: the accessibility tree on the masked screens (record only)`, () => {
  after(async () => {
    await sweepSeeded(env, caseId);
  });

  void it("creates the sentinel login, locks, and records the unlock screen with the master password typed", async () => {
    await flows.signIn(seed.email, env.launch);
    await flows.waitVaultList();
    await flows.createLogin(name, user, pw);
    await flows.waitItemListed(name);
    await flows.backToVaultRoot();
    await flows.lockFromOverflow();
    await flows.waitUnlockScreen();

    const empty = await flows.pageSource();
    saveDump(dir, "unlock-empty.xml", empty, [pw, seed.masterPassword]);
    report("unlock, empty field", auditMask(empty, pw));

    // The shared typing step, never read back (the lane's secret rule). The master password is the secret here.
    await flows.type("unlock password", BW.masterPassword, seed.masterPassword, true);
    await pause(1_000);
    const typed = await flows.pageSource();
    saveDump(dir, "unlock-typed.xml", typed, [pw, seed.masterPassword]);
    report("unlock, master password typed (master password audited)", auditMask(typed, seed.masterPassword));
    report("unlock, master password typed (item password audited)", auditMask(typed, pw));
    await flows.tap("unlock", BW.unlockButton);
    await flows.waitVaultList();
  });

  void it("records the item view masked, the edit screen, and the revealed control", async () => {
    await flows.waitItemListed(name);
    await flows.tap("open item", textContains(name));
    await flows.waitItemView();
    const view = await flows.pageSource();
    saveDump(dir, "item-view-masked.xml", view, [pw, seed.masterPassword]);
    report("item view, masked", auditMask(view, pw));

    await flows.tap("edit", BW.itemEdit);
    await pause(3_000);
    const edit = await flows.pageSource();
    saveDump(dir, "edit-screen.xml", edit, [pw, seed.masterPassword]);
    report("edit screen", auditMask(edit, pw));
    note(`edit screen texts: ${await flows.screenTexts()}`);
    await flows.leaveToTabs();

    await flows.tap("open item", textContains(name));
    await flows.waitItemView();
    await flows.tap("show password", BW.showPassword);
    await pause(1_500);
    const revealed = await flows.pageSource();
    saveDump(dir, "item-view-revealed.xml", revealed, [pw, seed.masterPassword]);
    const control = auditMask(revealed, pw);
    report("item view, revealed (control)", control);
    // The control must see the value, or the masked results above prove nothing.
    assert.ok(
      control.textHits + control.contentDescHits + control.lengthHits > 0,
      "CONTROL: the revealed view shows no secret",
    );
  });
});
