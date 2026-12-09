import { strict as assert } from "node:assert";
import { STRING_DOUBLING_SCRIPT } from "../../../src/fixtures/artefact-js.js";
import { expectDefect } from "../../../src/mobile/artefact/known-bug.js";
import { sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { CaseRun } from "../lane1/support.js";
import { installControl, noter, runDirOf } from "./support.js";
import { runBomb } from "./pdfjs-run.js";

/**
 * P3-AF-PDFJS-001 variant (a), string doubling, in its OWN job (it can take the emulator down: round 3 showed the low
 * memory killer kill the app and background processes, "min watermark is breached and swap is low"). The oracle, as the
 * case list writes it: alive (pidof), no ANR, meminfo under 600 MB, the UI answers within 5 s.
 *
 * Verdict rules (run 48070978337 showed the case that matters: the app was killed, and the adb shell calls after the kill
 * failed with exit 255):
 *  - the press and the post-press probes are made one by one (runBomb); a failed probe is recorded, not thrown;
 *  - a lowmemorykiller line that names the app is the KILL EVIDENCE and is the oracle verdict: the labelled assertion fails
 *    with that line in its message, and the known-bug marker turns it into the expected result;
 *  - when the app state cannot be read AND no kill line exists, the run is a HARNESS error (thrown, not a verdict);
 *  - the QA file is removed by one host-side adb call in runBomb, and a failure there is a named CLEANUP error.
 * The known-bug marker P3-AF-BUG-007 wraps the labelled assertions only. Observations: discovery run 47752750181, spec run
 * 47756981846 (lowmemorykiller), spec run 48070978337 (the app killed, the adb probes failed after the kill).
 */

const caseId = "P3-AF-PDFJS-001";
const CAP_KB = 600 * 1024;
const UI_LIMIT_MS = 5_000;

describe(`${caseId} (a) string doubling, own job`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);

  before(async () => {
    await c.boot();
    await installControl(noter(runDirOf("pdfjs-a-install")));
  });

  after(async () => {
    await c.leakCheck();
  });

  void it(`${caseId} (a) s += s, 40 times: the process survives, no ANR, under the cap, the UI answers`, async () => {
    const dir = runDirOf("pdfjs-a");
    const note = noter(dir);
    const r = await runBomb(c, sentinelName(prefix, "pdfjs-a.pdf"), STRING_DOUBLING_SCRIPT, dir, note);
    assert.equal(r.opened, true, "the form must open as a viewer");
    if (r.alive === undefined && r.killLines.length === 0) {
      throw new Error(
        `HARNESS: the app state could not be read and no kill line was logged; probes failed: ${r.probeErrors.join("; ")}`,
      );
    }
    await expectDefect(
      "P3-AF-BUG-007",
      "discovery 47752750181, spec 47756981846 and spec 48070978337: lowmemorykiller killed the app after the string-doubling press",
      () => {
        const killed = r.killLines.length > 0 ? ` (killed: ${r.killLines[0] ?? ""})` : "";
        assert.equal(r.alive, true, `the process must be alive after the press${killed}`);
        assert.equal(r.anr, false, "no ANR");
        assert.ok((r.pssKb ?? Infinity) < CAP_KB, `meminfo TOTAL ${String(r.pssKb)} kB under ${String(CAP_KB)} kB`);
        assert.ok((r.uiAnswerMs ?? Infinity) < UI_LIMIT_MS, `the UI answers within 5 s (${String(r.uiAnswerMs)} ms)`);
        return Promise.resolve();
      },
      (line) => {
        note(line);
      },
    );
  });
});
