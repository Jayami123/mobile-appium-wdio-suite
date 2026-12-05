import { pngStats, type PngStats, type Region } from "./png-stats.js";

/**
 * The region of the 320x640 screen where the viewer draws the page: below the app bar, above the tool bar. Measured on
 * run 47560611823 (docs/evidence/p3-af-smoke.md, "Render statistics, page region"): the viewer shows 0.02546 here at 6 s
 * and at 12 s, a blank page 0. The refusal screen measures 0.164, so this does NOT tell the viewer from the refusal
 * screen. The viewer marker (screens.ts) is the oracle; this is the second, weaker one.
 */
export const VIEWER_REGION: Region = { left: 0, top: 0.13, right: 1, bottom: 0.75 };
export const NON_BLANK_THRESHOLD = 0.005;

export function checkRendered(png: Uint8Array): { stats: PngStats; rendered: boolean } {
  const stats = pngStats(png, VIEWER_REGION);
  return { stats, rendered: stats.nonBackground > NON_BLANK_THRESHOLD };
}
