import { browser } from "@wdio/globals";
import { buildJsFormPdf, JS_BUTTON_RECT } from "../../../src/fixtures/artefact-js.js";
import { linkTapPoint } from "../../../src/mobile/artefact/link-geometry.js";
import { placeBytes, removeFromDownloads } from "../../../src/mobile/artefact/files.js";
import { openThroughPicker } from "../../../src/mobile/artefact/open.js";
import { pidOf } from "../../../src/mobile/artefact/process-death.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { clearLogcat, shell, tap } from "../../../src/oracles/adb.js";
import type { CaseRun } from "../lane1/support.js";
import { settlePageShot } from "../lane3/support.js";
import { ARTEFACT, saveText } from "./support.js";
import type { Note } from "./route.js";

/**
 * One document-JavaScript run (P3-AF-PDFJS-001). A form PDF with a push button whose mouse-up action is the given script
 * (src/fixtures/artefact-js.ts) is opened through the picker; the button is pressed by a tap at the centre of its rect, the
 * point computed from the screenshot-measured page (lane 3's rule, linkTapPoint). That tap is a DEVIATION (the viewer
 * exposes no node for a widget). After the press: process liveness (pidof), the meminfo TOTAL, the ANR and fatal lines of
 * logcat, the time the UI takes to answer a page-source read, the "form script" error lines (the app logs a failing script
 * at Log.w, scriptOutput in AppViewModel.kt), the alert text on screen, and any VIEW start in logcat.
 */

export const BUTTON_CENTRE = {
  x: (JS_BUTTON_RECT[0] + JS_BUTTON_RECT[2]) / 2,
  y: (JS_BUTTON_RECT[1] + JS_BUTTON_RECT[3]) / 2,
} as const;

export interface BombRun {
  readonly opened: boolean;
  readonly pressed: boolean;
  readonly alive: boolean;
  readonly pid: number | undefined;
  readonly pssKb: number | undefined;
  readonly anr: boolean;
  readonly fatal: boolean;
  readonly uiAnswerMs: number | undefined;
  readonly formScriptErrors: readonly string[];
  readonly alertText: string | undefined;
  readonly viewStarts: readonly string[];
  readonly settleAttempts: number | undefined;
}

/** The text of a script alert, as shown by the app (the dialog text is in the dump, not in logcat). */
export const POSITIVE_ALERT = "P3 POSITIVE CONTROL";

export async function runBomb(
  c: CaseRun,
  name: string,
  script: string,
  dir: string,
  note: Note,
  pressWaitMs = 5_000,
): Promise<BombRun> {
  const title = name.replace(/\.[^.]+$/, "");
  const empty: BombRun = {
    opened: false,
    pressed: false,
    alive: false,
    pid: undefined,
    pssKb: undefined,
    anr: false,
    fatal: false,
    uiAnswerMs: undefined,
    formScriptErrors: [],
    alertText: undefined,
    viewStarts: [],
    settleAttempts: undefined,
  };
  try {
    const placed = await placeBytes(name, buildJsFormPdf(script), undefined, 15_000);
    note(`${name}: listed ${String(placed.listed)}, script ${String(script.length)} bytes`);
    if (!placed.listed) throw new Error(`${name}: not listed by MediaStore (harness)`);
    await clearLogcat();
    await openThroughPicker(browser, c.app, c.common, name);
    const outcome = await c.waitOutcome(title, 20_000);
    note(`${name}: open outcome ${JSON.stringify(outcome)}`);
    if (outcome.kind !== "viewer") return { ...empty, alive: (await pidOf(deviceSh, ARTEFACT)) !== undefined };
    const settled = await settlePageShot(dir, `${title}-page.png`, note);
    const at = linkTapPoint(settled.page, JS_BUTTON_RECT);
    if (!at.inside) throw new Error(`${name}: the button is outside the measured page (labelled stop)`);
    note(`${name}: press DEVIATION at ${String(at.x)},${String(at.y)} (button centre on the screenshot page)`);
    await tap(at.x, at.y);
    await browser.pause(pressWaitMs);

    const pid = await pidOf(deviceSh, ARTEFACT);
    const pss = await shell(`dumpsys meminfo ${ARTEFACT}`).then((o) => {
      const m = /TOTAL(?: PSS)?:?\s+(\d+)/.exec(o);
      return m?.[1] === undefined ? undefined : Number(m[1]);
    });
    const started = Date.now();
    const xml = await browser.getPageSource();
    const uiAnswerMs = Date.now() - started;
    saveText(dir, `${title}-after.xml`, xml);
    const log = await shell("logcat -d");
    saveText(dir, `${title}-logcat.txt`, log);
    const lines = log.split(/\r?\n/);
    const alertText = /P3 POSITIVE CONTROL/.test(xml) ? POSITIVE_ALERT : undefined;
    const result: BombRun = {
      opened: true,
      pressed: true,
      alive: pid !== undefined,
      pid,
      pssKb: pss,
      anr: lines.some((l) => /ANR in com\.chethan616\.clearpdf/.test(l)),
      fatal: lines.some((l) => /FATAL EXCEPTION.*|Fatal signal/.test(l) && /clearpdf/.test(l)),
      uiAnswerMs,
      formScriptErrors: lines.filter((l) => /form script:/.test(l)).slice(0, 5),
      alertText,
      viewStarts: lines.filter((l) => /START.*act=android\.intent\.action\.VIEW/.test(l)).slice(0, 5),
      settleAttempts: settled.attempts,
    };
    note(`${name}: after press ${JSON.stringify({ ...result, formScriptErrors: result.formScriptErrors.length })}`);
    return result;
  } finally {
    await removeFromDownloads(name).catch(() => undefined);
    await c.resetToHome(10_000, 10_000);
  }
}
