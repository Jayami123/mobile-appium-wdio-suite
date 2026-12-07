// TEMPORARY discovery, removed before the PR is marked ready.
import { browser } from "@wdio/globals";
import { placeBytes, removeFromDownloads } from "../../../../src/mobile/artefact/files.js";
import { openThroughPicker } from "../../../../src/mobile/artefact/open.js";
import { clearLogcat, shell } from "../../../../src/oracles/adb.js";
import type { CaseRun } from "../../lane1/support.js";
import { ARTEFACT, discDir, listing, logSlice, noter, pidNow, saveShot, saveText, totalPssKb } from "./support.js";

/**
 * TEMPORARY discovery helper: places a QA-owned file in Downloads, opens it through the proven picker route, waits for an
 * outcome, and records the step (page source, screenshot, logcat slice, pid, meminfo, top threads, resumed activity).
 * The file is removed from Downloads at the end. Every number is recorded as observed; nothing is asserted.
 */
export interface OpenResult {
  readonly kind: string;
  readonly elapsedMs: number;
  readonly pid: number | undefined;
  readonly pssKb: number | undefined;
}

export async function openAndRecord(
  c: CaseRun,
  step: string,
  name: string,
  bytes: Buffer,
  limitMs: number,
  withTop = false,
): Promise<OpenResult> {
  const dir = discDir(step);
  const note = noter(dir);
  const title = name.replace(/\.[^.]+$/, "");
  try {
    const placed = await placeBytes(name, bytes, undefined, 15_000);
    note(`placed ${name}: listed by MediaStore ${String(placed.listed)}, ${String(bytes.length)} bytes`);
    if (!placed.listed) return { kind: "not-listed", elapsedMs: 0, pid: undefined, pssKb: undefined };
    await clearLogcat();
    const started = Date.now();
    await openThroughPicker(browser, c.app, c.common, name);
    const outcome = await c.waitOutcome(title, limitMs);
    const elapsedMs = Date.now() - started;
    note(`outcome ${outcome.kind} after ${String(elapsedMs)} ms (limit ${String(limitMs)} ms)`);
    const pid = await pidNow(ARTEFACT);
    const pssKb = await totalPssKb(ARTEFACT);
    note(`pid ${String(pid)}, meminfo TOTAL ${String(pssKb)} kB`);
    if (withTop) saveText(dir, "top-threads.txt", await shell("top -H -n 1 -b | head -60"));
    const xml = await browser.getPageSource();
    saveText(dir, "page.xml", xml);
    await saveShot(dir, "screen.png", note);
    const activity = await shell("dumpsys activity activities");
    saveText(dir, "activities.txt", activity);
    await logSlice(dir, "logcat.txt", note);
    saveText(dir, "listing.txt", await listing());
    return { kind: outcome.kind, elapsedMs, pid, pssKb };
  } catch (error) {
    note(`step failed (labelled, not a product result): ${error instanceof Error ? error.message : "unknown error"}`);
    return { kind: "step-error", elapsedMs: 0, pid: await pidNow(ARTEFACT), pssKb: undefined };
  } finally {
    await removeFromDownloads(name).catch(() => undefined);
    await c.resetToHome(10_000, 10_000);
  }
}
