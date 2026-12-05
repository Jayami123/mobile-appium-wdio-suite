import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { adb, screenshot } from "../../oracles/adb.js";

/**
 * Gate G3 (observation, never an assertion): what a screenshot looks like on a window the app may have marked
 * FLAG_SECURE. Numbers only; the verdict words are chosen by whoever reads them.
 */

export interface PngSummary {
  readonly bytes: number;
  readonly width: number;
  readonly height: number;
  /** Distinct pixel values (all channels, alpha included when the PNG has it). */
  readonly distinctColours: number;
  /** Share of the pixels that hold the most common value, 0 to 1. */
  readonly dominantShare: number;
}

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 4: 2, 6: 4 };

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** Decodes an 8-bit, non-interlaced PNG (grey, grey+alpha, RGB or RGBA) and counts its colours. Throws on anything else. */
export function summarizePng(png: Buffer): PngSummary {
  if (png.length < 8 || !png.subarray(0, 8).equals(SIGNATURE)) throw new Error("png: not a PNG");
  let width = 0;
  let height = 0;
  let colourType = -1;
  const data: Buffer[] = [];
  for (let at = 8; at + 8 <= png.length;) {
    const length = png.readUInt32BE(at);
    const type = png.toString("latin1", at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      colourType = body[9] ?? -1;
      if (body[8] !== 8) throw new Error("png: only 8-bit images are supported");
      if (body[12] !== 0) throw new Error("png: interlaced images are not supported");
    } else if (type === "IDAT") {
      data.push(body);
    } else if (type === "IEND") {
      break;
    }
    at += 12 + length;
  }
  const channels = CHANNELS[colourType];
  if (channels === undefined || width === 0 || height === 0)
    throw new Error("png: unsupported colour type or no header");
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  if (raw.length !== (stride + 1) * height) throw new Error("png: pixel data has the wrong length");
  const rows = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)] ?? 0;
    for (let x = 0; x < stride; x++) {
      const value = raw[y * (stride + 1) + 1 + x] ?? 0;
      const left = x >= channels ? (rows[y * stride + x - channels] ?? 0) : 0;
      const up = y > 0 ? (rows[(y - 1) * stride + x] ?? 0) : 0;
      const upLeft = y > 0 && x >= channels ? (rows[(y - 1) * stride + x - channels] ?? 0) : 0;
      let out: number;
      if (filter === 0) out = value;
      else if (filter === 1) out = value + left;
      else if (filter === 2) out = value + up;
      else if (filter === 3) out = value + Math.floor((left + up) / 2);
      else if (filter === 4) out = value + paeth(left, up, upLeft);
      else throw new Error("png: unknown filter type");
      rows[y * stride + x] = out & 0xff;
    }
  }
  const counts = new Map<string, number>();
  for (let p = 0; p < width * height; p++) {
    const key = rows.toString("latin1", p * channels, p * channels + channels);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const most = Math.max(...counts.values());
  return {
    bytes: png.length,
    width,
    height,
    distinctColours: counts.size,
    dominantShare: most / (width * height),
  };
}

/** The `dumpsys window` lines that speak about a secure window. Reported as they are; nothing is inferred from them. */
export function secureWindowLines(dumpsys: string, limit = 20): string[] {
  return dumpsys
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /FLAG_SECURE|\bSECURE\b|isSecure|\bsecure=/i.test(line))
    .slice(0, limit);
}

export function describeSummary(summary: PngSummary): string {
  return `bytes=${String(summary.bytes)} size=${String(summary.width)}x${String(summary.height)} distinct-colours=${String(summary.distinctColours)} dominant-share=${summary.dominantShare.toFixed(4)}`;
}

/**
 * Records one screen for G3: the Appium screenshot and `adb exec-out screencap -p` (both saved as PNG), the page source
 * length, and the secure-window lines of `dumpsys window`. Logs numbers only. Never throws: each part that fails is logged.
 */
export async function recordScreenCapture(
  browser: WebdriverIO.Browser,
  dir: string,
  name: string,
  log: (line: string) => void,
): Promise<void> {
  mkdirSync(dir, { recursive: true });
  const base = name.replace(/[^a-z0-9-]/gi, "-");
  const one = async (method: string, read: () => Promise<Buffer>): Promise<void> => {
    try {
      const png = await read();
      writeFileSync(join(dir, `g3-${base}-${method}.png`), png);
      log(`g3 ${name} ${method}: ${describeSummary(summarizePng(png))}`);
    } catch (error) {
      log(`g3 ${name} ${method}: failed (${error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? "") : ""})`);
    }
  };
  await one("appium", async () => Buffer.from(await browser.takeScreenshot(), "base64"));
  await one("adb", () => screenshot());
  try {
    const source = await browser.getPageSource();
    log(`g3 ${name} page-source: ${String(source.length)} characters, ${String(source.split("<").length - 1)} tags`);
  } catch (error) {
    log(`g3 ${name} page-source: failed (${error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? "") : ""})`);
  }
  try {
    const lines = secureWindowLines((await adb(["shell", "dumpsys", "window"], 20_000)).toString("utf8"));
    writeFileSync(join(dir, `g3-${base}-window-secure-lines.txt`), `${lines.join("\n")}\n`);
    log(`g3 ${name} window: ${String(lines.length)} secure-related line(s) in dumpsys window`);
  } catch {
    log(`g3 ${name} window: dumpsys window failed`);
  }
}
