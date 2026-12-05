import { inflateSync } from "node:zlib";

/**
 * Dependency-free PNG statistics for the "not blank" oracle. Reads 8-bit grey, RGB and RGBA PNGs without interlacing,
 * which is what `adb exec-out screencap -p` writes. Anything else throws: nothing is guessed.
 */
export interface PngStats {
  readonly width: number;
  readonly height: number;
  /** Pixels counted (the region). */
  readonly pixels: number;
  /** Fraction of counted pixels that differ from the most common colour by more than `tolerance`. */
  readonly nonBackground: number;
  /** The most common colour in the region, as "r,g,b". */
  readonly background: string;
}

/** A region as fractions of the image: left, top, right, bottom, each 0 to 1. */
export interface Region {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 6: 4 };

interface Decoded {
  readonly width: number;
  readonly height: number;
  readonly channels: number;
  readonly data: Buffer;
}

export function decodePng(png: Uint8Array): Decoded {
  const buffer = Buffer.from(png);
  if (buffer.length < 8 || !buffer.subarray(0, 8).equals(SIGNATURE)) throw new Error("png: bad signature");
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Buffer[] = [];
  for (let at = 8; at + 8 <= buffer.length;) {
    const length = buffer.readUInt32BE(at);
    const type = buffer.toString("latin1", at + 4, at + 8);
    const body = buffer.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const depth = body[8];
      const colour = body[9] ?? -1;
      if (depth !== 8) throw new Error("png: only 8-bit images are read");
      if (body[12] !== 0) throw new Error("png: interlaced images are not read");
      const found = CHANNELS[colour];
      if (found === undefined) throw new Error(`png: colour type ${String(colour)} is not read`);
      channels = found;
    } else if (type === "IDAT") {
      idat.push(body);
    } else if (type === "IEND") {
      break;
    }
    at += 12 + length;
  }
  if (width === 0 || height === 0 || channels === 0) throw new Error("png: no IHDR");
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  if (raw.length !== height * (stride + 1)) throw new Error("png: pixel data has the wrong length");
  const data = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? (data[y * stride + x - channels] ?? 0) : 0;
      const up = y > 0 ? (data[(y - 1) * stride + x] ?? 0) : 0;
      const upLeft = y > 0 && x >= channels ? (data[(y - 1) * stride + x - channels] ?? 0) : 0;
      const value = line[x] ?? 0;
      let out: number;
      switch (filter) {
        case 0:
          out = value;
          break;
        case 1:
          out = value + left;
          break;
        case 2:
          out = value + up;
          break;
        case 3:
          out = value + ((left + up) >> 1);
          break;
        case 4: {
          const p = left + up - upLeft;
          const pa = Math.abs(p - left);
          const pb = Math.abs(p - up);
          const pc = Math.abs(p - upLeft);
          out = value + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft);
          break;
        }
        default:
          throw new Error("png: unknown filter");
      }
      data[y * stride + x] = out & 0xff;
    }
  }
  return { width, height, channels, data };
}

export function pngStats(png: Uint8Array, region?: Region, tolerance = 32): PngStats {
  const { width, height, channels, data } = decodePng(png);
  const x0 = Math.floor((region?.left ?? 0) * width);
  const x1 = Math.ceil((region?.right ?? 1) * width);
  const y0 = Math.floor((region?.top ?? 0) * height);
  const y1 = Math.ceil((region?.bottom ?? 1) * height);
  const colour = (x: number, y: number): [number, number, number] => {
    const at = (y * width + x) * channels;
    const r = data[at] ?? 0;
    return channels === 1 ? [r, r, r] : [r, data[at + 1] ?? 0, data[at + 2] ?? 0];
  };
  const counts = new Map<string, number>();
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const key = colour(x, y).join(",");
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const pixels = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  if (pixels === 0) throw new Error("png: empty region");
  let background = "";
  let best = -1;
  for (const [key, count] of counts) {
    if (count > best) {
      best = count;
      background = key;
    }
  }
  const base = background.split(",").map(Number);
  let different = 0;
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const c = colour(x, y);
      if (c.some((value, index) => Math.abs(value - (base[index] ?? 0)) > tolerance)) different += 1;
    }
  }
  return { width, height, pixels, nonBackground: different / pixels, background };
}

/** True when more than `threshold` of the region is not the background colour. The threshold comes from discovery. */
export function isNonBlank(stats: PngStats, threshold: number): boolean {
  return stats.nonBackground > threshold;
}
