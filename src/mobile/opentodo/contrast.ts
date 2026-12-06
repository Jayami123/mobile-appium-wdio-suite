import { decodePng } from "../artefact/png-stats.js";

/** WCAG 2.x contrast maths and pixel sampling on a screenshot (P3-OT-A11Y-003, P3-OT-VIS-001/002). */
export type Rgb = readonly [number, number, number];

const channel = (v: number): number => {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};

export function luminance(c: Rgb): number {
  return 0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2]);
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/**
 * Samples a pixel box: the background is the most common colour, the foreground the colour farthest from it (by squared
 * RGB distance), so the ratio is the text against its own background. A flat box (one colour) returns ratio 1.
 */
export function boxContrast(png: Uint8Array, box: Box): { ratio: number; fg: Rgb; bg: Rgb; pixels: number } {
  const { width, height, channels, data } = decodePng(png);
  const x0 = Math.max(0, Math.floor(box.left));
  const x1 = Math.min(width, Math.ceil(box.right));
  const y0 = Math.max(0, Math.floor(box.top));
  const y1 = Math.min(height, Math.ceil(box.bottom));
  if (x1 <= x0 || y1 <= y0) throw new Error("contrast: empty box");
  const at = (x: number, y: number): Rgb => {
    const i = (y * width + x) * channels;
    const r = data[i] ?? 0;
    return channels === 1 ? [r, r, r] : [r, data[i + 1] ?? 0, data[i + 2] ?? 0];
  };
  const counts = new Map<string, number>();
  for (let y = y0; y < y1; y += 1)
    for (let x = x0; x < x1; x += 1) counts.set(at(x, y).join(","), (counts.get(at(x, y).join(",")) ?? 0) + 1);
  let bgKey = "";
  let best = -1;
  for (const [k, n] of counts) {
    if (n > best) {
      best = n;
      bgKey = k;
    }
  }
  const bg = bgKey.split(",").map(Number) as unknown as Rgb;
  let fg: Rgb = bg;
  let far = -1;
  for (const k of counts.keys()) {
    const c = k.split(",").map(Number) as unknown as Rgb;
    const d = (c[0] - bg[0]) ** 2 + (c[1] - bg[1]) ** 2 + (c[2] - bg[2]) ** 2;
    if (d > far) {
      far = d;
      fg = c;
    }
  }
  return { ratio: contrastRatio(fg, bg), fg, bg, pixels: (x1 - x0) * (y1 - y0) };
}

/**
 * Fraction of pixels that differ between two same-size screenshots by more than `tolerance` in any channel, ignoring the
 * boxes in `mask` (times, dates). Different sizes throw.
 */
export function diffFraction(a: Uint8Array, b: Uint8Array, mask: readonly Box[] = [], tolerance = 8): number {
  const pa = decodePng(a);
  const pb = decodePng(b);
  if (pa.width !== pb.width || pa.height !== pb.height || pa.channels !== pb.channels)
    throw new Error("diff: image sizes differ");
  const masked = (x: number, y: number): boolean =>
    mask.some((m) => x >= m.left && x < m.right && y >= m.top && y < m.bottom);
  let counted = 0;
  let different = 0;
  for (let y = 0; y < pa.height; y += 1) {
    for (let x = 0; x < pa.width; x += 1) {
      if (masked(x, y)) continue;
      counted += 1;
      const i = (y * pa.width + x) * pa.channels;
      for (let c = 0; c < pa.channels; c += 1) {
        if (Math.abs((pa.data[i + c] ?? 0) - (pb.data[i + c] ?? 0)) > tolerance) {
          different += 1;
          break;
        }
      }
    }
  }
  return counted === 0 ? 0 : different / counted;
}
