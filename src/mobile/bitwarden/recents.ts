import { pngStats, type Region } from "../artefact/png-stats.js";

/**
 * MASVS-004 (c): the task thumbnail in the recents screen. The launcher's overview exposes the thumbnail as the node
 * `com.android.launcher3:id/snapshot` (discovery run 47639882473, artifact p3-bw-l2-disc-b, after-recents.xml: bounds
 * [66,92][254,468] of a 320x640 screen). The screencap is system UI, not the app, so FLAG_SECURE does not blank the capture
 * of the overview itself; the thumbnail inside it is what the flag blanks. Blank means (almost) one colour inside the region.
 */
export const SNAPSHOT_ID = "com.android.launcher3:id/snapshot";

/** The thumbnail region as fractions of the screen, from the overview's page source. Undefined when the node is not there. */
export function snapshotRegion(pageSource: string, screenWidth: number, screenHeight: number): Region | undefined {
  const node = new RegExp(
    `resource-id="${SNAPSHOT_ID.replace(/[.:/]/g, "\\$&")}"[^>]*?bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`,
  ).exec(pageSource);
  if (node === null || screenWidth <= 0 || screenHeight <= 0) return undefined;
  const [l, t, r, b] = [node[1], node[2], node[3], node[4]].map(Number) as [number, number, number, number];
  if (r <= l || b <= t) return undefined;
  return { left: l / screenWidth, top: t / screenHeight, right: r / screenWidth, bottom: b / screenHeight };
}

/**
 * Measured in run 47641127745 (artifact p3-bw-l2-screen): the blank thumbnail had a non-background share of 0.0093 (the card's
 * rounded corners), the same card with capture allowed 0.3001. The limit sits between them, with room on both sides.
 */
export const BLANK_MAX = 0.03;
export const CONTENT_MIN = 0.05;

export interface Thumbnail {
  /** Share of pixels that differ from the region's dominant colour. */
  readonly nonBackground: number;
}

export function thumbnail(png: Uint8Array, region: Region): Thumbnail {
  return { nonBackground: pngStats(png, region).nonBackground };
}

/** Fail safe: "blank" only when the share is below the limit; a NaN or an unreadable image is not blank. */
export function isBlank(t: Thumbnail): boolean {
  return Number.isFinite(t.nonBackground) && t.nonBackground < BLANK_MAX;
}

export function hasContent(t: Thumbnail): boolean {
  return Number.isFinite(t.nonBackground) && t.nonBackground > CONTENT_MIN;
}
