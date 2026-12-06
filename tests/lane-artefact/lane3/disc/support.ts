// TEMPORARY discovery, removed before the PR is marked ready.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { type Box, centreOfBox } from "../../../../src/mobile/artefact/name-pick.js";
import { screenshot } from "../../../../src/oracles/adb.js";

/**
 * Shared pieces of the lane 3 discovery probes (docs/plans/2026-12-06-p3-af-lane3.md, phase A). The probes only RECORD: page
 * source, screenshot, logcat slices and notes go under one folder per probe, and no probe asserts product behaviour.
 * A failure here is a harness error with a labelled message, never a product observation.
 */

export const DISC_ROOT = join(process.cwd(), "artifacts", "artefact", "run");

/** One folder per probe under the artefact run folder. Created on first use. */
export function probeDir(name: string): string {
  const dir = join(DISC_ROOT, name);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** A note line in the probe's own notes file and in the console. Labels only; no values of secrets exist in these probes. */
export function noter(dir: string): (line: string) => void {
  const file = join(dir, "notes.txt");
  return (line: string): void => {
    appendFileSync(file, `${line}\n`, "utf8");
    console.log(`[disc] ${line}`);
  };
}

export function saveText(dir: string, file: string, text: string): void {
  writeFileSync(join(dir, file), text, "utf8");
}

/** A screenshot, or a note when the device refuses one. It never changes a verdict. */
export async function saveShot(dir: string, file: string, note: (line: string) => void): Promise<void> {
  await captureShot(dir, file, note);
}

/** As saveShot, and returns the PNG bytes (undefined when the device refuses) so that a probe can measure them. */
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

export const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Taps the centre of a node the caller has already picked by name and bounds (name-pick.ts). The gesture is anchored to
 * the node's bounds, not to an element form, so it is logged as a DEVIATION on every use.
 */
export async function tapBox(box: Box, label: string, note: (line: string) => void): Promise<void> {
  const at = centreOfBox(box);
  note(
    `${label}: DEVIATION: tap at the centre of the picked node's bounds ${String(at.x)},${String(at.y)}, not an element`,
  );
  await browser.execute("mobile: clickGesture", { x: at.x, y: at.y });
}
