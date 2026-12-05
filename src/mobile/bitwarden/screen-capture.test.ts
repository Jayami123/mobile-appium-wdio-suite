import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { deflateSync } from "node:zlib";
import { describeSummary, secureWindowLines, summarizePng } from "./screen-capture.js";

function chunk(type: string, body: Buffer): Buffer {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(body.length);
  return Buffer.concat([head, Buffer.from(type, "latin1"), body, Buffer.alloc(4)]);
}

/** A PNG with the given colour type (2 = RGB, 6 = RGBA), every row filter 0, pixels from `pixel(x, y)`. */
function png(width: number, height: number, colourType: 2 | 6, pixel: (x: number, y: number) => number[]): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = colourType;
  const rows: number[] = [];
  for (let y = 0; y < height; y++) {
    rows.push(0);
    for (let x = 0; x < width; x++) rows.push(...pixel(x, y));
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.from(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

void describe("summarizePng", () => {
  void it("counts one colour in a blank image", () => {
    const s = summarizePng(png(8, 4, 6, () => [0, 0, 0, 255]));
    assert.equal(s.distinctColours, 1);
    assert.equal(s.dominantShare, 1);
    assert.equal(s.width, 8);
    assert.equal(s.height, 4);
  });

  void it("counts the colours and the dominant share of a normal image", () => {
    const s = summarizePng(png(4, 4, 2, (x, y) => (y === 0 && x < 2 ? [255, 255, 255] : [10, 20, 30])));
    assert.equal(s.distinctColours, 2);
    assert.equal(s.dominantShare, 14 / 16);
  });

  void it("undoes the Sub, Up and Paeth filters", () => {
    // Two RGB pixels per row: row 0 filter Sub, row 1 filter Up, row 2 filter Paeth, all describing the same image.
    const header = Buffer.alloc(13);
    header.writeUInt32BE(2, 0);
    header.writeUInt32BE(3, 4);
    header[8] = 8;
    header[9] = 2;
    const raw = Buffer.from([
      1,
      5,
      6,
      7,
      0,
      0,
      0, // Sub: second pixel = first + 0
      2,
      0,
      0,
      0,
      1,
      1,
      1, // Up: row 0 plus these
      4,
      0,
      0,
      0,
      0,
      0,
      0, // Paeth of equal neighbours
    ]);
    const image = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", header),
      chunk("IDAT", deflateSync(raw)),
      chunk("IEND", Buffer.alloc(0)),
    ]);
    const s = summarizePng(image);
    // Decoded: [A A] [A B] [A B] with A = (5,6,7) and B = (6,7,8). A wrong unfilter would give other values.
    assert.equal(s.distinctColours, 2);
    assert.equal(s.dominantShare, 4 / 6);
  });

  void it("refuses what it cannot read", () => {
    assert.throws(() => summarizePng(Buffer.from("not a png")), /not a PNG/);
  });
});

void describe("secureWindowLines and describeSummary", () => {
  void it("keeps only the secure-related lines, trimmed", () => {
    const dump = [
      "  Window #1",
      "    mAttrs={flags=FLAG_SECURE FLAG_NOT_FOCUSABLE}",
      "    isSecure=true",
      "  other",
    ].join("\n");
    assert.deepEqual(secureWindowLines(dump), ["mAttrs={flags=FLAG_SECURE FLAG_NOT_FOCUSABLE}", "isSecure=true"]);
    assert.deepEqual(secureWindowLines("nothing here"), []);
  });

  void it("describes the numbers without a verdict", () => {
    const text = describeSummary({ bytes: 100, width: 2, height: 2, distinctColours: 1, dominantShare: 1 });
    assert.equal(text, "bytes=100 size=2x2 distinct-colours=1 dominant-share=1.0000");
  });
});
