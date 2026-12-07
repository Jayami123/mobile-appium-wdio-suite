// TEMPORARY discovery, removed before the PR is marked ready.
import { browser } from "@wdio/globals";
import { buildPdf } from "../../../../src/fixtures/artefact-pdf.js";
import { sentinelName, sentinelPrefix } from "../../../../src/mobile/artefact/sentinel.js";
import { adb, shell } from "../../../../src/oracles/adb.js";
import { CaseRun } from "../../lane1/support.js";
import { CONTROL, discDir, installControl, noter, saveText } from "./support.js";
import { openAndRecord } from "./open-probe.js";

/**
 * TEMPORARY discovery (P3-AF-LEAK-002 part a, round 1). The sentinel PDF is opened and recorded. Selecting text has no
 * proven selector in this lane, so the probe does NOT try to select: it records the page and stops with a labelled note.
 * The clip reader (the fixture's ClipReaderActivity, the same reader the lane 3 leak case uses) is then started to record
 * the clipboard it can see now, as a baseline: it logs `clip read=null` or the clip length and sensitive flag.
 * Part b (Read Aloud on a locked phone) is not probed: no TTS engine on this image (docs/evidence/p3-x-phase0.md).
 */

const caseId = "P3-AF-LEAK-DISC";
const SENTINEL_TEXT = "P3SENTINEL9004";

describe(`${caseId} discovery: copied text, baseline (records only)`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);

  before(async () => {
    await c.boot();
    await installControl(noter(discDir("disc-d3-install")));
  });

  afterEach(async () => {
    await c.resetToHome(10_000, 10_000);
  });

  after(async () => {
    await c.leakCheck();
  });

  void it("d3 leak: the sentinel PDF is opened and recorded; no selection is attempted without a proven selector", async () => {
    const name = sentinelName(prefix, "leak-sentinel.pdf");
    const result = await openAndRecord(c, "disc-d3-leak-open", name, buildPdf(SENTINEL_TEXT), 20_000);
    const note = noter(discDir("disc-d3-leak-open"));
    note(`result: kind ${result.kind}, elapsed ${String(result.elapsedMs)} ms`);
    note(
      "STOP: no proven selector for text selection in this lane; the copy path (AppViewModel.kt:1213) is not reached",
    );
  });

  void it("d3 clip baseline: the clip reader logs what it can see now, before any copy", async () => {
    const dir = discDir("disc-d3-clip-baseline");
    const note = noter(dir);
    await adb(["logcat", "-b", "all", "-c"]);
    await shell(`am start -n ${CONTROL}/com.p3fixture.ClipReaderActivity`);
    await browser.pause(4_000);
    const log = await shell("logcat -d -s P3FIX:I");
    saveText(dir, "clip-log.txt", log);
    for (const line of log.split(/\r?\n/).filter((l) => /P3FIX/.test(l))) note(`clip: ${line}`);
    note(`clipboard dump (shell): ${(await shell("dumpsys clipboard | head -20")).trim().split("\n").join(" | ")}`);
    await c.resetToHome(10_000, 10_000);
  });
});
