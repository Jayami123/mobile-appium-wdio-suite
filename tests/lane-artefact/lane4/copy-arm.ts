import { browser } from "@wdio/globals";
import { linkTapPoint } from "../../../src/mobile/artefact/link-geometry.js";
import { placeBytes, removeFromDownloads } from "../../../src/mobile/artefact/files.js";
import { openThroughPicker } from "../../../src/mobile/artefact/open.js";
import { clearLogcat, shell } from "../../../src/oracles/adb.js";
import type { CaseRun } from "../lane1/support.js";
import { CONTROL, saveShot, saveText } from "./support.js";
import { LABEL_COPY_TEXT, type Note, pollNoTaps, tapExactText } from "./route.js";
import { settlePageShot } from "../lane3/support.js";

/**
 * One copy arm of P3-AF-LEAK-002: place a PDF, open it through the picker, measure the page from a screenshot (lane 3's
 * rule), long press the word rect, poll for the selection menu, and tap "Copy text" when the row is there. The clip is
 * then read by the fixture's ClipReaderActivity (P3FIX lines). The long press is a DEVIATION (no element form exists).
 */

/** The PDF rect of the sentinel word (buildPdf: x 40, baseline 380, 64 pt; the word is 14 characters). */
export const WORD_RECT: readonly [number, number, number, number] = [40, 380, 580, 444];
/** The menu labels that prove the selection menu is on screen (content descriptions of its icons, ViewerOverlays.kt). */
export const MENU_MARKERS: readonly string[] = ["Add comment", "Highlight"];
const MENU_LIMIT_MS = 8_000;
const MENU_STEP_MS = 500;

export interface ArmResult {
  readonly opened: boolean;
  readonly menuShown: boolean;
  readonly copyRow: boolean;
  readonly durationMs: number | undefined;
  readonly clipLines: readonly string[];
  readonly pressesTried: readonly number[];
}

export async function copyArm(
  c: CaseRun,
  name: string,
  bytes: Buffer,
  dir: string,
  label: string,
  note: Note,
): Promise<ArmResult> {
  const title = name.replace(/\.[^.]+$/, "");
  const none: ArmResult = {
    opened: false,
    menuShown: false,
    copyRow: false,
    durationMs: undefined,
    clipLines: [],
    pressesTried: [],
  };
  try {
    const placed = await placeBytes(name, bytes, undefined, 15_000);
    note(`${label}: placed ${name}, listed ${String(placed.listed)}`);
    if (!placed.listed) return none;
    await openThroughPicker(browser, c.app, c.common, name);
    const outcome = await c.waitOutcome(title, 20_000);
    note(`${label}: open outcome ${JSON.stringify(outcome)}`);
    if (outcome.kind !== "viewer") return none;
    const settled = await settlePageShot(dir, `${label}-page.png`, note);
    const tap = linkTapPoint(settled.page, WORD_RECT);
    note(`${label}: word tap ${JSON.stringify(tap)} on page ${JSON.stringify(settled.page)}`);
    if (!tap.inside) return none;

    const tried: number[] = [];
    let xml = "";
    let copyRow = false;
    let menuShown = false;
    let durationMs: number | undefined;
    for (const ms of [1000, 1500]) {
      if (ms === 1500) {
        // one more press, after a reopen, as its own step (no retry loop)
        await c.resetToHome(3_000, 3_000).catch(() => undefined);
        await openThroughPicker(browser, c.app, c.common, name);
        await c.waitOutcome(title, 20_000);
        const again = await settlePageShot(dir, `${label}-reopen-page.png`, note);
        const tap2 = linkTapPoint(again.page, WORD_RECT);
        if (!tap2.inside) break;
        note(`${label}: second press 1500 ms DEVIATION at ${String(tap2.x)},${String(tap2.y)}`);
        tried.push(ms);
        await shell(
          `input swipe ${String(tap2.x)} ${String(tap2.y)} ${String(tap2.x)} ${String(tap2.y)} ${String(ms)}`,
        );
      } else {
        note(`${label}: first press 1000 ms DEVIATION at ${String(tap.x)},${String(tap.y)}`);
        tried.push(ms);
        await shell(`input swipe ${String(tap.x)} ${String(tap.y)} ${String(tap.x)} ${String(tap.y)} ${String(ms)}`);
      }
      const started = Date.now();
      const poll = await pollNoTaps(
        (s) => s.includes(LABEL_COPY_TEXT) || MENU_MARKERS.some((m) => s.includes(m)),
        MENU_LIMIT_MS,
        MENU_STEP_MS,
        note,
      );
      xml = poll.xml;
      saveText(dir, `${label}-press-${String(ms)}-menu.xml`, xml);
      await saveShot(dir, `${label}-press-${String(ms)}-menu.png`, note);
      copyRow = xml.includes(LABEL_COPY_TEXT);
      menuShown = MENU_MARKERS.some((m) => xml.includes(m));
      note(
        `${label}: ${String(ms)} ms: menu shown ${String(menuShown)}, "${LABEL_COPY_TEXT}" row ${String(copyRow)}, after ${String(Date.now() - started)} ms`,
      );
      if (copyRow) {
        durationMs = ms;
        break;
      }
    }
    if (!copyRow) return { opened: true, menuShown, copyRow, durationMs, clipLines: [], pressesTried: tried };
    if (!(await tapExactText(xml, LABEL_COPY_TEXT, note)))
      return { opened: true, menuShown, copyRow: false, durationMs, clipLines: [], pressesTried: tried };
    await browser.pause(1500);
    await clearLogcat();
    await shell(`am start -n ${CONTROL}/com.p3fixture.ClipReaderActivity`);
    await browser.pause(4_000);
    const log = await shell("logcat -d -s P3FIX:I");
    saveText(dir, `${label}-clip-log.txt`, log);
    const clipLines = log.split(/\r?\n/).filter((l) => /P3FIX/.test(l));
    for (const line of clipLines) note(`${label}: clip ${line}`);
    return { opened: true, menuShown, copyRow, durationMs, clipLines, pressesTried: tried };
  } finally {
    await removeFromDownloads(name).catch(() => undefined);
    await c.resetToHome(10_000, 10_000);
  }
}
