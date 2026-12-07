import { strict as assert } from "node:assert";
import { REGEX_SCRIPT } from "../../../src/fixtures/artefact-js.js";
import { sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { CaseRun } from "../lane1/support.js";
import { installControl, noter, runDirOf } from "./support.js";
import { runBomb } from "./pdfjs-run.js";

/**
 * P3-AF-PDFJS-001 variant (c), catastrophic regular expression, in its OWN job (it runs after the first job, see
 * pdfjs-pre.spec.ts). The oracle as in the case list: alive, no ANR, meminfo under 600 MB, the UI answers within 5 s.
 */

const caseId = "P3-AF-PDFJS-001";
const CAP_KB = 600 * 1024;
const UI_LIMIT_MS = 5_000;

describe(`${caseId} (c) catastrophic regex, own job`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);

  before(async () => {
    await c.boot();
    await installControl(noter(runDirOf("pdfjs-c-install")));
  });

  after(async () => {
    await c.leakCheck();
  });

  void it(`${caseId} (c) nested quantifiers on an almost-matching string: the process survives, the UI answers`, async () => {
    const dir = runDirOf("pdfjs-c");
    const r = await runBomb(c, sentinelName(prefix, "pdfjs-c.pdf"), REGEX_SCRIPT, dir, noter(dir));
    assert.equal(r.opened, true, "the form must open as a viewer");
    assert.equal(r.alive, true, "the process must be alive after the press");
    assert.equal(r.anr, false, "no ANR");
    assert.ok((r.pssKb ?? Infinity) < CAP_KB, `meminfo TOTAL ${String(r.pssKb)} kB under ${String(CAP_KB)} kB`);
    assert.ok((r.uiAnswerMs ?? Infinity) < UI_LIMIT_MS, `the UI answers within 5 s (${String(r.uiAnswerMs)} ms)`);
  });
});
