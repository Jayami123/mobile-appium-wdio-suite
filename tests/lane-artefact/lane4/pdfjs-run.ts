import { browser } from "@wdio/globals";
import { buildJsFormPdf, JS_BUTTON_RECT } from "../../../src/fixtures/artefact-js.js";
import { linkTapPoint } from "../../../src/mobile/artefact/link-geometry.js";
import { placeBytes } from "../../../src/mobile/artefact/files.js";
import { openThroughPicker } from "../../../src/mobile/artefact/open.js";
import { pidOf } from "../../../src/mobile/artefact/process-death.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { adb, clearLogcat, shell, tap } from "../../../src/oracles/adb.js";
import type { CaseRun } from "../lane1/support.js";
import { settlePageShot } from "../lane3/support.js";
import { ARTEFACT, saveText, shq } from "./support.js";
import type { Note } from "./route.js";

/**
 * One document-JavaScript run (P3-AF-PDFJS-001). A form PDF with a push button whose mouse-up action is the given script
 * (src/fixtures/artefact-js.ts) is opened through the picker; the button is pressed by a tap at the centre of its rect, the
 * point computed from the screenshot-measured page (lane 3's rule, linkTapPoint). That tap is a DEVIATION (the viewer
 * exposes no node for a widget). After the press: process liveness (pidof), the meminfo TOTAL, the ANR and fatal lines of
 * logcat, the time the UI takes to answer a page-source read, the "form script" error lines (the app logs a failing script
 * at Log.w, scriptOutput in AppViewModel.kt), the alert text on screen, and any VIEW start in logcat.
 *
 * Every post-press probe is made on its own (probe): an adb or WebDriver failure is recorded with its message and does not
 * end the run. The kill evidence is the lowmemorykiller line for the app in logcat. A run in which the app's state can be
 * neither read nor shown killed is a harness error, not a verdict (the caller decides). The QA file is removed in the
 * finally by ONE host-side adb call (cleanupQaFile): a failure there is thrown by name.
 */

export const BUTTON_CENTRE = {
  x: (JS_BUTTON_RECT[0] + JS_BUTTON_RECT[2]) / 2,
  y: (JS_BUTTON_RECT[1] + JS_BUTTON_RECT[3]) / 2,
} as const;

export interface BombRun {
  readonly opened: boolean;
  readonly pressed: boolean;
  /** true or false when the pid was read; undefined when the read itself failed. */
  readonly alive: boolean | undefined;
  readonly pid: number | undefined;
  readonly pssKb: number | undefined;
  readonly anr: boolean;
  readonly fatal: boolean;
  readonly uiAnswerMs: number | undefined;
  readonly formScriptErrors: readonly string[];
  readonly alertText: string | undefined;
  readonly viewStarts: readonly string[];
  readonly settleAttempts: number | undefined;
  /** lowmemorykiller lines that name the app (the kill evidence), from the last 5000 logcat lines. */
  readonly killLines: readonly string[];
  /** Probes that failed, by name and message. Empty when every probe answered. */
  readonly probeErrors: readonly string[];
}

/** The text of a script alert, as shown by the app (the dialog text is in the dump, not in logcat). */
export const POSITIVE_ALERT = "P3 POSITIVE CONTROL";

const KILL_RE = /lowmemorykiller: Kill 'com\.chethan616\.clearpdf'/;

/** Runs one probe; a failure is returned with its name and message, never thrown. */
export async function probe<T>(
  name: string,
  fn: () => Promise<T>,
): Promise<{ readonly value?: T; readonly error?: string }> {
  try {
    return { value: await fn() };
  } catch (error) {
    return { error: `${name}: ${error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? "error") : "error"}` };
  }
}

/**
 * Removes one QA file from Downloads with ONE host-side adb call, no retry. A failure is thrown with its name, so that the
 * cleanup can never pass silently. The name must be QA-owned (sentinel.ts).
 */
export async function cleanupQaFile(name: string): Promise<void> {
  const path = `/sdcard/Download/${name}`;
  try {
    await adb(["shell", `rm -f ${shq(path)}`], 30_000);
  } catch (error) {
    const reason = error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? "") : "";
    throw new Error(`CLEANUP: the single host-side attempt to remove ${name} failed (${reason})`, { cause: error });
  }
}

export async function runBomb(
  c: CaseRun,
  name: string,
  script: string,
  dir: string,
  note: Note,
  pressWaitMs = 5_000,
): Promise<BombRun> {
  const title = name.replace(/\.[^.]+$/, "");
  const probeErrors: string[] = [];
  const noteError = (p: { readonly error?: string }): void => {
    if (p.error !== undefined) {
      probeErrors.push(p.error);
      note(`PROBE FAILED: ${p.error}`);
    }
  };

  const body = async (): Promise<BombRun> => {
    const placed = await placeBytes(name, buildJsFormPdf(script), undefined, 15_000);
    note(`${name}: listed ${String(placed.listed)}, script ${String(script.length)} bytes`);
    if (!placed.listed) throw new Error(`${name}: not listed by MediaStore (harness)`);
    await clearLogcat();
    await openThroughPicker(browser, c.app, c.common, name);
    const outcome = await c.waitOutcome(title, 20_000);
    note(`${name}: open outcome ${JSON.stringify(outcome)}`);
    if (outcome.kind !== "viewer") {
      const alive = await probe("pid after the open", () => pidOf(deviceSh, ARTEFACT));
      noteError(alive);
      return {
        opened: false,
        pressed: false,
        alive: alive.error === undefined ? alive.value !== undefined : undefined,
        pid: alive.value,
        pssKb: undefined,
        anr: false,
        fatal: false,
        uiAnswerMs: undefined,
        formScriptErrors: [],
        alertText: undefined,
        viewStarts: [],
        settleAttempts: undefined,
        killLines: [],
        probeErrors,
      };
    }
    const settled = await settlePageShot(dir, `${title}-page.png`, note);
    const at = linkTapPoint(settled.page, JS_BUTTON_RECT);
    if (!at.inside) throw new Error(`${name}: the button is outside the measured page (labelled stop)`);
    note(`${name}: press DEVIATION at ${String(at.x)},${String(at.y)} (button centre on the screenshot page)`);
    await tap(at.x, at.y);
    await browser.pause(pressWaitMs);

    const pid = await probe("pid after the press", () => pidOf(deviceSh, ARTEFACT));
    noteError(pid);
    const pss = await probe("meminfo after the press", () =>
      shell(`dumpsys meminfo ${ARTEFACT}`).then((o) => {
        const m = /TOTAL(?: PSS)?:?\s+(\d+)/.exec(o);
        return m?.[1] === undefined ? undefined : Number(m[1]);
      }),
    );
    noteError(pss);
    const started = Date.now();
    const xml = await probe("page source after the press", () => browser.getPageSource());
    const uiAnswerMs = xml.error === undefined ? Date.now() - started : undefined;
    noteError(xml);
    if (xml.value !== undefined) saveText(dir, `${title}-after.xml`, xml.value);
    const log = await probe("logcat after the press", () => shell("logcat -d -t 5000"));
    noteError(log);
    const text = log.value ?? "";
    if (log.value !== undefined) saveText(dir, `${title}-logcat.txt`, text);
    const lines = text.split(/\r?\n/);
    const killLines = lines.filter((l) => KILL_RE.test(l));
    const alertText = xml.value !== undefined && /P3 POSITIVE CONTROL/.test(xml.value) ? POSITIVE_ALERT : undefined;
    const result: BombRun = {
      opened: true,
      pressed: true,
      alive: pid.error === undefined ? pid.value !== undefined : undefined,
      pid: pid.value,
      pssKb: pss.value,
      anr: lines.some((l) => /ANR in com\.chethan616\.clearpdf/.test(l)),
      fatal: lines.some((l) => /FATAL EXCEPTION.*|Fatal signal/.test(l) && /clearpdf/.test(l)),
      uiAnswerMs,
      formScriptErrors: lines.filter((l) => /form script:/.test(l)).slice(0, 5),
      alertText,
      viewStarts: lines.filter((l) => /START.*act=android\.intent\.action\.VIEW/.test(l)).slice(0, 5),
      settleAttempts: settled.attempts,
      killLines: killLines.slice(0, 5),
      probeErrors,
    };
    note(
      `${name}: after press ${JSON.stringify({ ...result, formScriptErrors: result.formScriptErrors.length, killLines: result.killLines.length })}`,
    );
    for (const line of killLines.slice(0, 5)) note(`KILL EVIDENCE: ${line}`);
    return result;
  };

  let outcome: BombRun | undefined;
  let failure: Error | undefined;
  try {
    outcome = await body();
  } catch (error) {
    failure = error instanceof Error ? error : new Error(String(error));
  }
  // the QA file is removed even when the app is dead: one host-side attempt, a named error if it fails
  let cleanupError: Error | undefined;
  try {
    await cleanupQaFile(name);
  } catch (error) {
    cleanupError = error instanceof Error ? error : new Error(String(error));
  }
  const reset = await probe("reset to home", () => c.resetToHome(10_000, 10_000));
  noteError(reset);
  if (cleanupError !== undefined) throw cleanupError;
  if (failure !== undefined) throw failure;
  if (outcome === undefined) throw new Error(`${name}: no outcome (harness)`);
  return outcome;
}
