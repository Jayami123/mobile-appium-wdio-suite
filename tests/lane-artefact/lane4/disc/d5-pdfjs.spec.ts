// TEMPORARY discovery, removed before the PR is marked ready.
import { browser } from "@wdio/globals";
import {
  buildJsFormPdf,
  JS_BOMBS,
  JS_BUTTON_RECT,
  JS_PAGE,
  type JsBomb,
} from "../../../../src/fixtures/artefact-js.js";
import { placeBytes, removeFromDownloads } from "../../../../src/mobile/artefact/files.js";
import { openThroughPicker } from "../../../../src/mobile/artefact/open.js";
import { sentinelName, sentinelPrefix } from "../../../../src/mobile/artefact/sentinel.js";
import { clearLogcat, shell, tap } from "../../../../src/oracles/adb.js";
import { CaseRun } from "../../lane1/support.js";
import {
  ARTEFACT,
  discDir,
  requireRoot,
  listing,
  logSlice,
  noter,
  pageBox,
  pidNow,
  saveShot,
  saveText,
  totalPssKb,
} from "./support.js";

/**
 * TEMPORARY discovery (P3-AF-PDFJS-001, round 1). The form PDF is opened through the picker route. The push button is
 * pressed by a tap at the centre of its rect, computed from the viewer's page box (the same DEVIATION as lane 3: the viewer
 * exposes no node for a widget, and the tap is logged as one). Variants run LAST and in risk order: (e) the launch
 * request (must not start a VIEW by itself: the prompt is recorded, Open is NEVER tapped), (d) the 250 KiB script, (b)
 * nested arrays, (c) the regex, (a) string doubling. After each press: pid, meminfo TOTAL against the 600 MB cap of the
 * case list, ANR and FATAL lines, the resumed activity, the time for the page source to answer, and a screenshot. The
 * dead process is recorded, and the next variant starts from a fresh open. Nothing here asserts product behaviour.
 */

const caseId = "P3-AF-PDFJS-DISC";
const ORDER: readonly JsBomb["id"][] = ["e", "d", "b", "c", "a"];
const CAP_KB = 600 * 1024;
const PAGE_LIMIT_MS = 20_000;
const SETTLE_MS = 5_000;

const centre = (): { readonly x: number; readonly y: number } => ({
  x: (JS_BUTTON_RECT[0] + JS_BUTTON_RECT[2]) / 2,
  y: (JS_BUTTON_RECT[1] + JS_BUTTON_RECT[3]) / 2,
});

describe(`${caseId} discovery: document JavaScript bombs (records only)`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);

  before(async () => {
    await c.boot();
    await requireRoot(noter(discDir("disc-d5-root")));
  });

  afterEach(async () => {
    await c.resetToHome(10_000, 10_000);
  });

  after(async () => {
    await c.leakCheck();
  });

  for (const id of ORDER) {
    const bomb = JS_BOMBS.find((b) => b.id === id);
    void it(`d5 variant ${id}: open, press, record`, async () => {
      if (bomb === undefined) throw new Error(`no bomb ${id} (harness)`);
      const step = `disc-d5-${id}`;
      const dir = discDir(step);
      const note = noter(dir);
      const name = sentinelName(prefix, `js-${id}.pdf`);
      note(`variant ${id}: ${bomb.label}, script ${String(bomb.script.length)} bytes`);
      try {
        const placed = await placeBytes(name, buildJsFormPdf(bomb.script), undefined, 15_000);
        if (!placed.listed) {
          note("not listed by MediaStore: stopped (labelled)");
          return;
        }
        await clearLogcat();
        await openThroughPicker(browser, c.app, c.common, name);
        const outcome = await c.waitOutcome(name.replace(/\.[^.]+$/, ""), PAGE_LIMIT_MS);
        note(`open outcome: ${outcome.kind}`);
        const before = await browser.getPageSource();
        saveText(dir, "page-before.xml", before);
        await saveShot(dir, "before.png", note);

        const size = await browser.getWindowSize();
        const box = pageBox(before, size.width * size.height);
        if (box === undefined) {
          note("no page element in the viewer source: no tap (labelled stop)");
          return;
        }
        const scale = (box.right - box.left) / JS_PAGE.width;
        const at = centre();
        const x = Math.round(box.left + at.x * scale);
        const y = Math.round(box.top + (JS_PAGE.height - at.y) * scale);
        note(`DEVIATION: button tap at ${String(x)},${String(y)} from the page box ${JSON.stringify(box)}`);
        await tap(x, y);
        await browser.pause(SETTLE_MS);

        const pid = await pidNow(ARTEFACT);
        const pss = await totalPssKb(ARTEFACT);
        note(
          `after press: pid ${String(pid)}, alive ${String(pid !== undefined)}, meminfo TOTAL ${String(pss)} kB, cap ${String(CAP_KB)} kB`,
        );
        const started = Date.now();
        const after = await browser.getPageSource();
        note(`page source answered in ${String(Date.now() - started)} ms (length ${String(after.length)})`);
        saveText(dir, "page-after.xml", after);
        await saveShot(dir, "after.png", note);
        const lines = await logSlice(dir, "logcat.txt", note);
        for (const line of lines.filter((l) => /ANR|FATAL|START.*VIEW/.test(l))) note(`signal: ${line}`);
        saveText(dir, "top-threads.txt", await shell("top -H -n 1 -b | head -60"));
        saveText(dir, "listing.txt", await listing());
        if (id === "e")
          note("(e): Open was NOT tapped; a VIEW start is recorded above only if one appeared without it");
      } finally {
        await removeFromDownloads(name).catch(() => undefined);
        await c.resetToHome(10_000, 10_000);
      }
    });
  }
});
