import { strict as assert } from "node:assert";
import { expectDefect } from "../../../src/mobile/artefact/known-bug.js";
import { textContains } from "../../../src/mobile/bitwarden/flows.js";
import { type NodeReport, nodeReports } from "../../../src/mobile/bitwarden/mask-audit.js";
import { BW } from "../../../src/mobile/bitwarden/screens.js";
import { makeEnv, sweepSeeded } from "../support.js";
import { leakSecrets, noter, pause, runDir, saveDump, seedLeakLogin } from "./support.js";

/**
 * P3-BW-LEAK-001: masked secrets stay masked in the accessibility tree (lane 3, promoted from discovery job a).
 * Unknown before the run; the discovery observed the leaks listed below, and this spec's first run is the second observation.
 *
 * Oracle, as in the case list. In every MASKED state no node's text, content-desc or hint contains a secret or its TRUE
 * LENGTH, and every password node carries password=true. The control is the revealed item view, which must show the item
 * password (so the audit provably sees secrets).
 *
 * The rule for the length (src/mobile/bitwarden/mask-audit.ts exposesLength): a node exposes a secret's length when its text
 * is only mask characters and the text is exactly as long as the secret. A fixed eight-character mask never matches a longer
 * secret; a masked field as long as the secret does.
 *
 * Secrets: the item password, the hidden custom field, the TOTP seed (16 bytes, 26 characters, so its length is not the same as
 * the master password's 32), and the master password on the unlock screen. Every secret is checked on every masked screen.
 * Each screen is its own test, so a red row names the exact screen. Nothing is printed: rows carry labels, hit kinds and
 * lengths, and every dump is scrubbed of every secret before it is written.
 */

const caseId = "P3-BW-LEAK-001";
/** The known-bug marker (expectDefect): a second observation is run 47753643445 (discovery) and this job's run 47756715038. */
const BUG_ID = "P3-BW-BUG-002";
const BUG_EVIDENCE = "runs 47753643445 (discovery, job p3-bw-l3-disc-a) and 47756715038 (job p3-bw-l3-leak-001)";
const env = makeEnv();
const { client, flows, seed } = env;
const dir = runDir("leak-001");
const note = noter(dir);
const s = leakSecrets(env.runId, "leak001");
const secrets: Readonly<Record<string, string>> = {
  master: seed.masterPassword,
  "item-pw": s.pw,
  hidden: s.hidden,
  totp: s.totp,
};
const scrub = [seed.masterPassword, s.pw, s.hidden, s.totp, s.note, s.user, s.name, s.hiddenName];

/** Records every node that matters for the case (a hit, a password flag, or a mask), labels and kinds only. */
function recordRows(screen: string, xml: string): NodeReport[] {
  const rows = nodeReports(xml, secrets);
  for (const r of rows) {
    if (r.hits.length === 0 && !r.password && !r.maskOnly) continue;
    note(
      `${screen} node ${String(r.index)} ${r.tag} password=${String(r.password)} length=${String(r.textLength)} mask-only=${String(r.maskOnly)} label="${r.label}" hits=[${r.hits.join(",")}]`,
    );
  }
  saveDump(dir, `${screen}.xml`, xml, scrub);
  saveDump(dir, `${screen}.rows.json`, `${JSON.stringify(rows, null, 2)}\n`, []);
  return rows;
}

/** The oracle for one masked screen: every exposure and every unflagged mask, named by node index, in one assertion. */
function maskedOracle(screen: string, rows: readonly NodeReport[]): () => Promise<void> {
  return () => {
    const exposures = rows
      .filter((r) => r.hits.length > 0)
      .map((r) => `node ${String(r.index)} (${r.tag}) ${r.hits.join("+")}`);
    const unflagged = rows
      .filter((r) => r.maskOnly && !r.password)
      .map((r) => `node ${String(r.index)} (${r.tag}) masked without password=true`);
    const problems = [...exposures, ...unflagged];
    assert.deepEqual(
      problems,
      [],
      `${screen}: the masked state exposes a secret or its length: ${problems.join("; ")}`,
    );
    return Promise.resolve();
  };
}

void describe(`${caseId} masked secrets stay masked in the accessibility tree (plausible finding)`, () => {
  after(async () => {
    await sweepSeeded(env, caseId);
  });

  void it("unlock screen with the master password typed: no node exposes the item password, the hidden field, the TOTP seed or the master password", async () => {
    const session = await env.session(seed.email, seed.masterPassword);
    await seedLeakLogin(client, session, s);
    await flows.signIn(seed.email, env.launch);
    await flows.waitVaultList();
    await flows.waitItemListed(s.name);
    await flows.lockFromOverflow();
    await flows.waitUnlockScreen();
    // The shared secret typing step (never read back), as lane 1's unlock uses it. The master password is typed, not tapped.
    await flows.type("unlock password", BW.masterPassword, seed.masterPassword, true);
    await pause(1_000);
    const rows = recordRows("unlock-master-typed", await flows.pageSource());
    await flows.tap("unlock", BW.unlockButton);
    await flows.waitVaultList();
    await expectDefect(BUG_ID, BUG_EVIDENCE, maskedOracle("unlock screen (master password typed)", rows), note);
  });

  void it("item view, masked: no node exposes the item password, the hidden field, the TOTP seed or the master password", async () => {
    await flows.waitItemListed(s.name);
    await flows.tap("open item", textContains(s.name));
    await flows.waitItemView();
    const rows = recordRows("item-view-masked", await flows.pageSource());
    await expectDefect(BUG_ID, BUG_EVIDENCE, maskedOracle("item view (masked)", rows), note);
  });

  void it("edit screen: no node exposes the item password, the hidden field, the TOTP seed or the master password", async () => {
    await flows.tap("edit", BW.itemEdit);
    await pause(3_000);
    const rows = recordRows("edit-screen", await flows.pageSource());
    await flows.leaveToTabs();
    await expectDefect(BUG_ID, BUG_EVIDENCE, maskedOracle("edit screen", rows), note);
  });

  void it("control: the item view after Show shows the item password to the audit (the oracle sees a secret)", async () => {
    await flows.tap("open item", textContains(s.name));
    await flows.waitItemView();
    await flows.tap("show password", BW.showPassword);
    await pause(1_500);
    const rows = recordRows("item-view-revealed-control", await flows.pageSource());
    const seen = rows.some((r) => r.hits.some((h) => h.startsWith("item-pw:")));
    assert.equal(seen, true, "CONTROL: the revealed item view does not show the item password to the audit");
  });
});
