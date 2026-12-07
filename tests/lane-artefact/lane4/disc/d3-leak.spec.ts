// TEMPORARY discovery, removed before the PR is marked ready.
import { browser } from "@wdio/globals";
import { buildPdf } from "../../../../src/fixtures/artefact-pdf.js";
import { placeBytes, removeFromDownloads } from "../../../../src/mobile/artefact/files.js";
import { openThroughPicker } from "../../../../src/mobile/artefact/open.js";
import { sentinelName, sentinelPrefix } from "../../../../src/mobile/artefact/sentinel.js";
import { clearLogcat, shell } from "../../../../src/oracles/adb.js";
import { CaseRun } from "../../lane1/support.js";
import { CONTROL, discDir, installControl, noter, pageBox, saveShot, saveText } from "./support.js";
import { LABEL_COPY_TEXT, pollNoTaps, tapExactText } from "./route.js";

/**
 * TEMPORARY discovery (P3-AF-LEAK-002 part a, round 1, second pass). Route found in the source: a long press on a page word
 * selects it (ViewerScreen.kt:281-286, `selectWordAt` then the selection menu), and the selection menu's row "Copy text"
 * (strings.xml viewer_copy_text, ViewerOverlays.kt:257) calls copySelection (AppViewModel.kt:1213-1221, setPrimaryClip).
 * The long press has no element form: it is a DEVIATION, anchored to the page box at the sentinel word's position (the PDF
 * draws it at x 40, baseline 380, 64 pt, buildPdf). Each step stops with a labelled note when its label is not in the dump.
 * After Copy, the fixture's ClipReaderActivity is brought to the foreground (it reads the clip on focus, tag P3FIX) and
 * `clip sensitive=` is recorded. The copy-disallowed control has NO route in this lane: see the note in the second test.
 */

const caseId = "P3-AF-LEAK-DISC";
const SENTINEL_TEXT = "P3SENTINEL9004";
const WORD_X_PT = 100;
const WORD_Y_PT = 410;
const PAGE_W = 612;
const PAGE_H = 792;

describe(`${caseId} discovery: copied PDF text and the clip (records only)`, () => {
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

  void it("d3 copy: long press the sentinel word, Copy text, then read the clip", async () => {
    const dir = discDir("disc-d3-copy");
    const note = noter(dir);
    const name = sentinelName(prefix, "copy-sentinel.pdf");
    const title = name.replace(/\.[^.]+$/, "");
    try {
      const placed = await placeBytes(name, buildPdf(SENTINEL_TEXT), undefined, 15_000);
      note(`placed ${name}: listed ${String(placed.listed)}`);
      if (!placed.listed) {
        note("STOP: not listed by MediaStore (labelled)");
        return;
      }
      await openThroughPicker(browser, c.app, c.common, name);
      const outcome = await c.waitOutcome(title, 20_000);
      note(`open outcome: ${JSON.stringify(outcome)}`);
      if (outcome.kind !== "viewer") {
        note("STOP: the sentinel PDF did not open as a viewer");
        return;
      }
      const viewer = await browser.getPageSource();
      saveText(dir, "viewer.xml", viewer);
      await saveShot(dir, "viewer.png", note);

      const size = await browser.getWindowSize();
      const box = pageBox(viewer, size.width * size.height);
      note(`page box (largest inner node, DEVIATION anchor): ${JSON.stringify(box ?? null)}`);
      if (box === undefined) {
        note("STOP: no page element in the viewer dump");
        return;
      }
      const scale = (box.right - box.left) / PAGE_W;
      const x = Math.round(box.left + WORD_X_PT * scale);
      const y = Math.round(box.top + (PAGE_H - WORD_Y_PT) * scale);
      note(`DEVIATION: long press (1000 ms swipe in place) at ${String(x)},${String(y)} on the sentinel word`);
      await shell(`input swipe ${String(x)} ${String(y)} ${String(x)} ${String(y)} 1000`);

      const menu = await pollNoTaps((xml) => xml.includes(LABEL_COPY_TEXT), 8_000, 500, note);
      saveText(dir, "selection-menu.xml", menu.xml);
      await saveShot(dir, "selection.png", note);
      note(`selection menu poll: matched ${String(menu.matched)}, after ${String(menu.elapsedMs)} ms`);
      if (!menu.matched) {
        note(`STOP: no "${LABEL_COPY_TEXT}" row after the long press (no proven route past this step)`);
        return;
      }
      if (!(await tapExactText(menu.xml, LABEL_COPY_TEXT, note))) {
        note("STOP: Copy text is not one clickable parent");
        return;
      }
      await browser.pause(1500);

      await clearLogcat();
      await shell(`am start -n ${CONTROL}/com.p3fixture.ClipReaderActivity`);
      await browser.pause(4_000);
      const log = await shell("logcat -d -s P3FIX:I");
      saveText(dir, "clip-log.txt", log);
      for (const line of log.split(/\r?\n/).filter((l) => /P3FIX/.test(l))) note(`clip: ${line}`);
      note(`the clip reader's lines are the record: sensitive flag is "clip sensitive=" (none means no clip extras)`);
    } finally {
      await removeFromDownloads(name).catch(() => undefined);
      await c.resetToHome(10_000, 10_000);
    }
  });

  void it("d3 control: copy disallowed, NO route in this lane (recorded, not attempted)", () => {
    const note = noter(discDir("disc-d3-control"));
    note("NO ROUTE: the app's Set password tool calls doc_protect with open_password only (AppViewModel.kt:2414);");
    note("copy restrictions need permissions_password (automation tools.rs:906, lib.rs:1715-1746).");
    note("src/fixtures has no encryption or permissions builder, so no copy-disallowed PDF can be made here.");
  });

  void it("d3 clip baseline: the clip reader logs what it can see before any copy", async () => {
    const dir = discDir("disc-d3-clip-baseline");
    const note = noter(dir);
    await clearLogcat();
    await shell(`am start -n ${CONTROL}/com.p3fixture.ClipReaderActivity`);
    await browser.pause(4_000);
    const log = await shell("logcat -d -s P3FIX:I");
    saveText(dir, "clip-log.txt", log);
    for (const line of log.split(/\r?\n/).filter((l) => /P3FIX/.test(l))) note(`clip: ${line}`);
    await c.resetToHome(10_000, 10_000);
  });
});
