import { strict as assert } from "node:assert";
import { crc32, deflateSync } from "node:zlib";
import { describe, it } from "node:test";
import { isNonBlank, pngStats } from "./png-stats.js";

function chunk(type: string, body: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, "latin1");
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
  return Buffer.concat([head, body, tail]);
}

/** RGBA PNG from a pixel function; `filter` picks the scanline filter used for every row. */
function png(
  width: number,
  height: number,
  pixel: (x: number, y: number) => [number, number, number],
  filter = 0,
): Buffer {
  const stride = width * 4;
  const rows: Buffer[] = [];
  const previous = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 1) {
    const line = Buffer.alloc(stride);
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = pixel(x, y);
      line.set([r, g, b, 255], x * 4);
    }
    const out = Buffer.alloc(stride + 1);
    out[0] = filter;
    for (let i = 0; i < stride; i += 1) {
      const left = i >= 4 ? (line[i - 4] ?? 0) : 0;
      const up = previous[i] ?? 0;
      const sub = filter === 1 ? left : filter === 2 ? up : 0;
      out[i + 1] = ((line[i] ?? 0) - sub) & 0xff;
    }
    previous.set(line);
    rows.push(out);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.concat(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const WHITE: [number, number, number] = [255, 255, 255];
const BLACK: [number, number, number] = [0, 0, 0];

void describe("pngStats", () => {
  void it("reads a blank image as all background", () => {
    const stats = pngStats(png(40, 80, () => WHITE));
    assert.equal(stats.nonBackground, 0);
    assert.equal(stats.background, "255,255,255");
    assert.equal(isNonBlank(stats, 0.001), false);
  });

  void it("reads a page with a text-like block as non-blank", () => {
    const stats = pngStats(png(40, 80, (x, y) => (x >= 10 && x < 30 && y >= 30 && y < 40 ? BLACK : WHITE)));
    assert.equal(stats.nonBackground, (20 * 10) / (40 * 80));
    assert.equal(isNonBlank(stats, 0.01), true);
  });

  void it("reads the same image through the sub and up filters", () => {
    const pixel = (x: number, y: number): [number, number, number] => (x === y ? BLACK : WHITE);
    const plain = pngStats(png(16, 16, pixel, 0));
    assert.deepEqual(pngStats(png(16, 16, pixel, 1)), plain);
    assert.deepEqual(pngStats(png(16, 16, pixel, 2)), plain);
  });

  void it("counts only the region asked for", () => {
    const image = png(40, 80, (_x, y) => (y >= 60 ? BLACK : WHITE));
    assert.equal(pngStats(image, { left: 0, top: 0, right: 1, bottom: 0.5 }).nonBackground, 0);
    assert.equal(pngStats(image, { left: 0, top: 0.75, right: 1, bottom: 1 }).nonBackground, 0);
    assert.equal(pngStats(image).nonBackground, 0.25);
  });

  void it("ignores a small colour drift inside the tolerance", () => {
    const stats = pngStats(png(10, 10, (x) => (x % 2 === 0 ? WHITE : [250, 250, 250])));
    assert.equal(stats.nonBackground, 0);
  });

  void it("refuses data that is not a PNG", () => {
    assert.throws(() => pngStats(Buffer.from("not a png at all")), /signature/);
  });
});
