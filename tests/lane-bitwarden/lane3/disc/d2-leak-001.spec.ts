import { textContains } from "../../../../src/mobile/bitwarden/flows.js";
import { BW } from "../../../../src/mobile/bitwarden/screens.js";
import { makeEnv, sweepSeeded } from "../../support.js";
import { leakSecrets, noter, pause, rowSummary, rowsOf, runDir, saveDump, seedLeakLogin } from "../support.js";

/**
 * TEMPORARY DISCOVERY, job p3-bw-l3-disc-a (suite bw-l3-disc-a). Record only, never counted.
 * P3-BW-LEAK-001 (plan D2, revised in round 2). The seeded user's login carries every secret the case names: the password,
 * a hidden custom field, a TOTP seed and a note (seeded through the REST client, see seedLeakLogin). Every screen is audited
 * per node (text, content-desc, hint and the password flag) for the sentinel values and for the true length of each secret.
 * The screens: the unlock screen before and after the master password is typed (the shared secret typing step, as lane 1's
 * unlock uses it, never read back), the item view masked, the edit screen, and the item view after the password's Show
 * control (the revealed control, which proves the audit can see a secret).
 *
 * Nothing is printed. The per-node rows are written as JSON with the hit labels only (no node value), and every dump is
 * scrubbed. The hidden field's own reveal control and the TOTP code's copy are not tapped here (LEAK-002 covers copies).
 */

const caseId = "P3-BW-LEAK-001";
const env = makeEnv();
const { client, flows, seed } = env;
const dir = runDir("d2-leak-001");
const note = noter(dir);
const s = leakSecrets(env.runId, "leak001");
/** Labels are the only thing the rows carry; the values stay in this closure. */
const secrets = {
  master: seed.masterPassword,
  "item-pw": s.pw,
  "item-user": s.user,
  hidden: s.hidden,
  totp: s.totp,
  note: s.note,
};
const scrub = [seed.masterPassword, s.pw, s.user, s.hidden, s.note, s.totp, s.name, s.hiddenName];

function record(label: string, xml: string): void {
  const rows = rowsOf(xml, secrets);
  note(`${label}: ${rowSummary(rows)}`);
  saveDump(dir, `${label}.xml`, xml, scrub);
  saveDump(dir, `${label}.rows.json`, `${JSON.stringify(rows, null, 2)}\n`, []);
}

void describe(`${caseId} discovery d2: the accessibility tree on every masked screen (record only)`, () => {
  after(async () => {
    await sweepSeeded(env, caseId);
  });

  void it("seeds the login, locks, and audits the unlock screen before and after the master password is typed", async () => {
    const session = await env.session(seed.email, seed.masterPassword);
    await seedLeakLogin(client, session, s);
    await flows.signIn(seed.email, env.launch);
    await flows.waitVaultList();
    await flows.waitItemListed(s.name);
    await flows.lockFromOverflow();
    await flows.waitUnlockScreen();
    record("unlock-empty", await flows.pageSource());

    await flows.type("unlock password", BW.masterPassword, seed.masterPassword, true);
    await pause(1_000);
    record("unlock-master-typed", await flows.pageSource());
    await flows.tap("unlock", BW.unlockButton);
    await flows.waitVaultList();
  });

  void it("audits the item view masked, the edit screen, and the item view after Show (the control)", async () => {
    await flows.waitItemListed(s.name);
    await flows.tap("open item", textContains(s.name));
    await flows.waitItemView();
    record("item-view-masked", await flows.pageSource());

    await flows.tap("edit", BW.itemEdit);
    await pause(3_000);
    record("edit-screen", await flows.pageSource());
    await flows.leaveToTabs();

    await flows.tap("open item", textContains(s.name));
    await flows.waitItemView();
    await flows.tap("show password", BW.showPassword);
    await pause(1_500);
    const revealed = await flows.pageSource();
    record("item-view-revealed-control", revealed);
    const rows = rowsOf(revealed, secrets);
    const controlSeen = rows.some((r) => r.hits.some((h) => h.startsWith("item-pw:")));
    note(`CONTROL: the revealed item view shows the item password to the audit: ${String(controlSeen)}`);
    note("not run this round: the hidden field's own reveal and the TOTP code (LEAK-002 covers the copy routes)");
  });
});
