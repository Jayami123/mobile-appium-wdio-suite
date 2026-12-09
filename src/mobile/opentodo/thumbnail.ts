import { decodePng } from "../artefact/png-stats.js";

/**
 * Recents thumbnail comparison for P3-OT-LEAK-002 (pure functions; the spec does the device I/O). The card region comes from
 * the Recents page source (never guessed); the card shows the app's screen scaled into that box, so each reference screen is
 * scaled to the box and compared per colour channel. The distance is the mean absolute difference over RGB (0 to 255).
 */

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** The first node of a page source whose text matches `pick` and that carries bounds, as a Box. Undefined when none. */
export function cardBounds(source: string, pick: RegExp): Box | undefined {
  for (const node of source.split("<")) {
    if (!pick.test(node)) continue;
    const m = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node);
    if (m === null) continue;
    const box = { left: Number(m[1]), top: Number(m[2]), right: Number(m[3]), bottom: Number(m[4]) };
    if (box.right > box.left && box.bottom > box.top) return box;
  }
  return undefined;
}

/** Mean absolute difference (RGB, 0 to 255) between the card box of `capture` and `reference` scaled to that box. */
export function scaledDistance(capture: Uint8Array, box: Box, reference: Uint8Array): number {
  const c = decodePng(capture);
  const r = decodePng(reference);
  if (c.channels < 3 || r.channels < 3) throw new Error("thumbnail: the captures need at least RGB");
  if (box.left < 0 || box.top < 0 || box.right > c.width || box.bottom > c.height)
    throw new Error("thumbnail: the card box is outside the capture");
  const w = box.right - box.left;
  const h = box.bottom - box.top;
  let total = 0;
  let count = 0;
  for (let y = 0; y < h; y += 1) {
    const sy = Math.min(r.height - 1, Math.floor(((y + 0.5) * r.height) / h));
    for (let x = 0; x < w; x += 1) {
      const sx = Math.min(r.width - 1, Math.floor(((x + 0.5) * r.width) / w));
      const ci = ((box.top + y) * c.width + box.left + x) * c.channels;
      const ri = (sy * r.width + sx) * r.channels;
      for (let k = 0; k < 3; k += 1) {
        total += Math.abs((c.data[ci + k] ?? 0) - (r.data[ri + k] ?? 0));
        count += 1;
      }
    }
  }
  return count === 0 ? 0 : total / count;
}

export interface Judgement {
  /** The reference screen the thumbnail is closer to: "before" (the sentinel screen) or "blank" (the empty list). */
  readonly closer: "before" | "blank";
  /** Whether the control screen is farther from the thumbnail than the closer reference. */
  readonly discriminates: boolean;
}

/**
 * Judges the three distances. The method discriminates only when the unrelated control screen is farther from the thumbnail
 * than the closer of the two references; otherwise the verdict is not valid and the caller must stop (HARNESS).
 */
export function judge(d: { readonly before: number; readonly blank: number; readonly control: number }): Judgement {
  const closer = d.before <= d.blank ? "before" : "blank";
  const closest = Math.min(d.before, d.blank);
  return { closer, discriminates: d.control > closest };
}
