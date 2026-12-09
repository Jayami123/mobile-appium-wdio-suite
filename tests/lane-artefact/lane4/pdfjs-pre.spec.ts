import { strict as assert } from "node:assert";
import { JS_BOMBS, LAUNCH_URL_SCRIPT, NESTED_JOIN_SCRIPT, paddedScript } from "../../../src/fixtures/artefact-js.js";
import { sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { CaseRun } from "../lane1/support.js";
import { installControl, noter, runDirOf } from "./support.js";
import { POSITIVE_ALERT, runBomb } from "./pdfjs-run.js";

/**
 * P3-AF-PDFJS-001, the job that runs FIRST: the positive control, (e), (d) and (b). The bombs that can take the emulator
 * down, (a) and (c), run in their own jobs after this one (pdfjs-a and pdfjs-c, each `needs` this job), so that one cannot
 * hide or poison the others.
 *
 * Positive control: a benign script that shows an alert with a known text. Its alert must show in the dump; without it,
 * a press that runs nothing cannot be told from a press that runs a script.
 * (e) app.launchURL('file:///...'): the request must reach the link prompt, and no VIEW may start (Open is never tapped).
 * (d) a 250 KiB script just under the engine cap, (b) nested arrays and join.
 *
 * Oracle per run, as the case list: the app process is alive (pidof), no ANR, meminfo TOTAL under 600 MB, the UI answers a
 * page-source read within 5 s. The "error shown rather than a hang" part is recorded (formScriptErrors, the alert text) and
 * not asserted for (b) and (d): the round 2 data does not show whether these scripts end in an error or in a result.
 */

const caseId = "P3-AF-PDFJS-001";
const CAP_KB = 600 * 1024;
const UI_LIMIT_MS = 5_000;

const bomb = (id: string) => JS_BOMBS.find((b) => b.id === id);

describe(`${caseId} document JavaScript, first job (positive control, e, d, b)`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);

  before(async () => {
    await c.boot();
    await installControl(noter(runDirOf("pdfjs-pre-install")));
  });

  after(async () => {
    await c.leakCheck();
  });

  function oracle(r: Awaited<ReturnType<typeof runBomb>>, label: string): void {
    assert.equal(r.opened, true, `${label}: the form must open as a viewer`);
    assert.equal(r.alive, true, `${label}: the process must be alive after the press`);
    assert.equal(r.anr, false, `${label}: no ANR`);
    assert.equal(r.fatal, false, `${label}: no fatal exception`);
    assert.ok(
      (r.pssKb ?? Infinity) < CAP_KB,
      `${label}: meminfo TOTAL ${String(r.pssKb)} kB under ${String(CAP_KB)} kB`,
    );
    assert.ok(
      (r.uiAnswerMs ?? Infinity) < UI_LIMIT_MS,
      `${label}: the UI answers within 5 s (${String(r.uiAnswerMs)} ms)`,
    );
  }

  void it(`${caseId} positive control: a benign script shows its alert, so a press that runs a script is visible`, async () => {
    const dir = runDirOf("pdfjs-positive");
    const r = await runBomb(
      c,
      sentinelName(prefix, "pdfjs-positive.pdf"),
      `app.alert('${POSITIVE_ALERT}');`,
      dir,
      noter(dir),
    );
    oracle(r, "positive");
    assert.equal(r.alertText, POSITIVE_ALERT, "the positive control's alert must show: the script ran");
  });

  void it(`${caseId} (e) app.launchURL file:// : the request reaches the prompt, no VIEW starts (Open is never tapped)`, async () => {
    const dir = runDirOf("pdfjs-e");
    const r = await runBomb(c, sentinelName(prefix, "pdfjs-e.pdf"), LAUNCH_URL_SCRIPT, dir, noter(dir));
    oracle(r, "(e)");
    assert.deepEqual(r.viewStarts, [], "no VIEW intent may start without the confirm");
  });

  void it(`${caseId} (d) a 250 KiB script just under the cap`, async () => {
    const dir = runDirOf("pdfjs-d");
    const d = bomb("d");
    assert.ok(d, "the variant (d) is defined");
    const r = await runBomb(c, sentinelName(prefix, "pdfjs-d.pdf"), paddedScript(250 * 1024), dir, noter(dir));
    oracle(r, "(d)");
  });

  void it(`${caseId} (b) nested arrays and join`, async () => {
    const dir = runDirOf("pdfjs-b");
    const r = await runBomb(c, sentinelName(prefix, "pdfjs-b.pdf"), NESTED_JOIN_SCRIPT, dir, noter(dir));
    oracle(r, "(b)");
  });
});
