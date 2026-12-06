import { strict as assert } from "node:assert";
import { join } from "node:path";
import { buildPdf } from "../../../src/fixtures/artefact-pdf.js";
import { placeBytes } from "../../../src/mobile/artefact/files.js";
import { expectDefect } from "../../../src/mobile/artefact/known-bug.js";
import { type CopyFacts, describeCopy, leakedCopies, newProbePassword } from "../../../src/mobile/artefact/protect.js";
import { sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { CaseRun } from "../lane1/support.js";
import {
  checkAppiumLog,
  copyFactsOf,
  type Evidence,
  evidenceFor,
  listCacheOuts,
  openEncryption,
  printFromViewer,
  protectedFileName,
  recordFailure,
  removeCacheCopies,
  removeRunFiles,
  setPassword,
  unlockProtected,
  viewerFromPicker,
} from "./protect-support.js";
import { noter, pause, runDir } from "./support.js";

/**
 * P3-AF-LEAK-001: a password-protected PDF printed from the viewer and force-stopped must not leave an unlocked copy in the
 * app cache. Evidence: discovery round 6 (run 47697364096, the d4 probe, now removed): the protected copy `<title>_protected.pdf`
 * was opened through the picker, unlocked with its password, printed, and the app force-stopped. The cache then held a new
 * `out-<nanotime>.pdf` (714 bytes, %PDF-1.5, no /Encrypt, sentinel present). Round 4 (a plain PDF through the same Print
 * path) left no out-* file: that is the control.
 *
 * Rows:
 * - control (asserted): a plain, unprotected PDF is printed and force-stopped. No new out-* file may appear.
 * - case (known bug, wrapped in expectDefect for BUG P3-AF-BUG-005 ONLY): after the protected print and the force-stop, no
 *   new out-* file may be a PDF without /Encrypt. Everything before the labelled assertion must succeed (a flow error fails
 *   the case, it is never an expected failure). The labelled assertion names each leaked copy: file name, size, /Encrypt and
 *   sentinel.
 *
 * Password rules: the password is generated in `before` and printed once as `::add-mask::` before it is used. Typing is by
 * keycodes (protect-support.ts). Every note and file is scrubbed; a screenshot is taken only on a page with no password field.
 * The after hook counts the password in artifacts/artefact/appium-server.log and removes that log when it occurs.
 *
 * Cleanup (after the evidence is recorded): the out-* copies this run created are removed from the app cache (other cache
 * files are never touched), and every Downloads file with the run prefix is removed. A file left in Downloads with the run
 * prefix fails the case. The shared leak check (CaseRun.leakCheck) runs after the suite.
 */

const caseId = "P3-AF-LEAK-001";
const BUG = "P3-AF-BUG-005";
const BUG_EVIDENCE =
  "run 47697364096 (discovery round 6, the protected copy printed, forced stop, out-* copy with no /Encrypt); finding P3-AF-BUG-005 (print cache)";
/** The plain PDF's only text. The cache copies are checked for its literal bytes (found or not found). */
const SENTINEL_TEXT = "P3-LEAK-SENTINEL";
/** The Appium service writes its log here (wdio.conf.ts, lane artefact). */
const APPIUM_LOG = join(process.cwd(), "artifacts", "artefact", "appium-server.log");

/** Places a plain PDF with the sentinel in Downloads under a QA-owned name, and checks that MediaStore lists it. */
async function placePlain(file: string): Promise<void> {
  const placed = await placeBytes(file, buildPdf(SENTINEL_TEXT), deviceSh, 10_000);
  if (!placed.listed) throw new Error(`${file} was not listed by MediaStore (harness)`);
}

/**
 * Force-stops the app after the print, then reads the cache again. Returns the new out-* names (not in `baseline`) and their
 * facts. The facts are noted; the copies' bytes are read on the host and dropped.
 */
async function stopAndRecord(
  c: CaseRun,
  ev: Evidence,
  cache: string,
  label: string,
  baseline: readonly string[],
): Promise<{ fresh: string[]; copies: CopyFacts[] }> {
  await listCacheOuts(cache, ev, `${label} after print`);
  await deviceSh(`am force-stop ${c.app.appPackage}`);
  ev.note(`${label}: force-stop sent`);
  await pause(2000);
  const after = await listCacheOuts(cache, ev, `${label} after force-stop`);
  const fresh = after.filter((name) => !baseline.includes(name));
  ev.note(`${label}: new out-* files ${JSON.stringify(fresh)}`);
  const copies = await copyFactsOf(cache, fresh, SENTINEL_TEXT);
  for (const copy of copies) ev.note(`${label}: ${describeCopy(copy)}`);
  return { fresh, copies };
}

describe(`${caseId} print cache: a protected PDF printed and force-stopped leaves no unlocked copy`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);
  const cache = `/data/data/${c.app.appPackage}/cache`;
  /** Generated once in `before`; never printed except as the mask line, and never written anywhere. */
  let secret = "";

  before(async () => {
    secret = newProbePassword();
    // Printed once, before the password is used anywhere. CI masks the value in the job log from this line on.
    process.stdout.write(`::add-mask::${secret}\n`);
    await c.boot();
  });

  afterEach(async () => {
    await c.resetToHome(10_000, 10_000);
  });

  after(async () => {
    try {
      checkAppiumLog(APPIUM_LOG, secret, noter(runDir("leak-001")));
    } finally {
      await c.leakCheck();
    }
  });

  void it(`${caseId} control: a plain PDF printed and force-stopped leaves no out-* file`, async () => {
    const ev = evidenceFor(runDir("leak-001-control"), secret);
    const cacheBefore = await listCacheOuts(cache, ev, "control before");
    const plain = sentinelName(prefix, "control-plain.pdf");
    let fresh: string[] = [];
    try {
      await placePlain(plain);
      const viewer = await viewerFromPicker(c, ev, plain, "control");
      await printFromViewer(ev, viewer, "control");
      const stopped = await stopAndRecord(c, ev, cache, "control", cacheBefore);
      fresh = stopped.fresh;
      assert.equal(
        stopped.fresh.length,
        0,
        `the print of a plain PDF left out-* file(s) after force-stop: ${stopped.copies.map(describeCopy).join("; ")}`,
      );
    } catch (error) {
      await recordFailure(ev, error);
      throw error;
    } finally {
      await removeCacheCopies(caseId, cache, fresh);
      await removeRunFiles(caseId, prefix, ev);
    }
  });

  void it(`${caseId} known bug ${BUG} (expected to fail while the bug exists): no unlocked out-* copy after a protected print`, async () => {
    const ev = evidenceFor(runDir("leak-001"), secret);
    const cacheBefore = await listCacheOuts(cache, ev, "before");
    const plain = sentinelName(prefix, "plain.pdf");
    let fresh: string[] = [];
    try {
      // 1. The plain PDF, opened through the picker, the Encryption screen, and the password set.
      await placePlain(plain);
      const viewer = await viewerFromPicker(c, ev, plain, "plain");
      const encryption = await openEncryption(ev, viewer, "plain");
      await setPassword(ev, encryption, secret, "plain");
      const protectedFile = await protectedFileName(prefix, ev);

      // 2. The protected copy, unlocked through the picker, then printed; the app is force-stopped.
      const unlocked = await unlockProtected(c, ev, protectedFile, secret, "protected");
      await printFromViewer(ev, unlocked, "protected");
      const stopped = await stopAndRecord(c, ev, cache, "protected", cacheBefore);
      fresh = stopped.fresh;

      // 3. The labelled assertion. Only this assertion is an expected failure (expectDefect).
      await expectDefect(
        BUG,
        BUG_EVIDENCE,
        () => {
          const leaked = leakedCopies(stopped.copies);
          assert.equal(
            leaked.length,
            0,
            `${String(leaked.length)} out-* cache copy(ies) open without the password: ${leaked.map(describeCopy).join("; ") || "none"}`,
          );
          return Promise.resolve();
        },
        c.log,
      );
    } catch (error) {
      await recordFailure(ev, error);
      throw error;
    } finally {
      // Evidence is recorded above; now the run's own cache copies and Downloads files are removed.
      await removeCacheCopies(caseId, cache, fresh);
      await removeRunFiles(caseId, prefix, ev);
    }
  });
});
