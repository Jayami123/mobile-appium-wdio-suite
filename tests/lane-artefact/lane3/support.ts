import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { PageUnsettledError, type SettledPage, waitForSettledPage } from "../../../src/mobile/artefact/page-settle.js";
import { type Box, centreOfBox } from "../../../src/mobile/artefact/name-pick.js";
import { screenshot } from "../../../src/oracles/adb.js";

/**
 * Shared pieces of the lane 3 case specs (docs/plans/2026-12-06-p3-af-lane3.md). Each case writes its evidence under one
 * folder per row or per case, under the artefact run folder, and a note line goes to that folder's notes file and to the
 * console. A screenshot the device refuses is noted and never changes a verdict.
 */

const RUN_ROOT = join(process.cwd(), "artifacts", "artefact", "run");

/** One evidence folder under the artefact run folder. Created on first use. */
export function runDir(name: string): string {
  const dir = join(RUN_ROOT, name);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** A note line in the folder's notes file and in the console. Labels and values that are not secrets only. */
export function noter(dir: string): (line: string) => void {
  const file = join(dir, "notes.txt");
  return (line: string): void => {
    appendFileSync(file, `${line}\n`, "utf8");
    console.log(`[lane3] ${line}`);
  };
}

export function saveText(dir: string, file: string, text: string): void {
  writeFileSync(join(dir, file), text, "utf8");
}

/** A screenshot, or a note when the device refuses one. */
export async function saveShot(dir: string, file: string, note: (line: string) => void): Promise<void> {
  await captureShot(dir, file, note);
}

/** As saveShot, and returns the PNG bytes (undefined when the device refuses) so that the caller can measure them. */
export async function captureShot(
  dir: string,
  file: string,
  note: (line: string) => void,
): Promise<Buffer | undefined> {
  try {
    const bytes = await screenshot();
    writeFileSync(join(dir, file), bytes);
    return bytes;
  } catch {
    note(`${file}: screenshot not available`);
    return undefined;
  }
}

export function saveBytes(dir: string, file: string, bytes: Uint8Array): void {
  writeFileSync(join(dir, file), bytes);
}

/**
 * Screenshots the viewer until the page measures validly (page-settle.ts): the transient title chip can cover the page
 * edges for a few seconds after the viewer opens. Each attempt overwrites `file`, so it holds the last screenshot. No tap.
 * On timeout the last screenshot is also kept as `<file>-unsettled.png` and the error is rethrown.
 */
export async function settlePageShot(dir: string, file: string, note: (line: string) => void): Promise<SettledPage> {
  try {
    return await waitForSettledPage(() => captureShot(dir, file, note), {
      onAttempt: (attempt, page) => {
        note(
          `${file}: attempt ${String(attempt)} ${page === undefined ? "no page region" : `top ${String(page.top)} height ${String(page.height)} width ${String(page.width)}`}`,
        );
      },
    });
  } catch (error) {
    if (error instanceof PageUnsettledError && error.lastPng !== undefined)
      saveBytes(dir, file.replace(/\.png$/, "-unsettled.png"), error.lastPng);
    throw error;
  }
}

export const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Taps the centre of a node the caller has already picked by name and bounds (name-pick.ts). The gesture is anchored to
 * the node's bounds, not to an element form, so every use is logged as a DEVIATION.
 */
export async function tapBox(box: Box, label: string, note: (line: string) => void): Promise<void> {
  const at = centreOfBox(box);
  note(
    `${label}: DEVIATION: tap at the centre of the picked node's bounds ${String(at.x)},${String(at.y)}, not an element`,
  );
  await browser.execute("mobile: clickGesture", { x: at.x, y: at.y });
}
