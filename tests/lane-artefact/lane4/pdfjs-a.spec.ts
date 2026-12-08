import { strict as assert } from "node:assert";
import { STRING_DOUBLING_SCRIPT } from "../../../src/fixtures/artefact-js.js";
import { sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { expectDefect } from "../../../src/mobile/artefact/known-bug.js";
import { CaseRun } from "../lane1/support.js";
import { installControl, noter, runDirOf } from "./support.js";
import { runBomb } from "./pdfjs-run.js";

/**
 * P3-AF-PDFJS-001 variant (a), string doubling, in its OWN job (it can take the emulator down: round 3 showed the low
 * memory killer kill the app and background processes, "min watermark is breached and swap is low"). The oracle, as the
 * case list writes it: alive (pidof), no ANR, meminfo under 600 MB, the UI answers within 5 s. The process death is the
 * expected RED: no known-bug marker yet; the round 3 run was the first observation.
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
    const r = await runBomb(c, sentinelName(prefix, "pdfjs-a.pdf"), STRING_DOUBLING_SCRIPT, dir, noter(dir));
    assert.equal(r.opened, true, "the form must open as a viewer");
    // Known bug P3-AF-BUG-007: the labelled assertion must fail while the process dies. Two observations: discovery run
    // 47752750181 and this spec's run 47756981846 (lowmemorykiller). Only this row is wrapped.
    await expectDefect(
      "P3-AF-BUG-007",
      "discovery 47752750181 (job c) and spec 47756981846: lowmemorykiller killed the app after the string-doubling press",
      () => {
        assert.equal(r.alive, true, "the process must be alive after the press");
        assert.equal(r.anr, false, "no ANR");
        assert.ok((r.pssKb ?? Infinity) < CAP_KB, `meminfo TOTAL ${String(r.pssKb)} kB under ${String(CAP_KB)} kB`);
        assert.ok((r.uiAnswerMs ?? Infinity) < UI_LIMIT_MS, `the UI answers within 5 s (${String(r.uiAnswerMs)} ms)`);
        return Promise.resolve();
      },
      (line) => {
        noter(dir)(line);
      },
    );
  });
});
