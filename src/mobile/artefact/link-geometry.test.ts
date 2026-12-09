import { strict as assert } from "node:assert";
import { crc32, deflateSync } from "node:zlib";
import { describe, it } from "node:test";
import { expectedPageHeight, findPageRect, linkTapPoint, type PageRect } from "./link-geometry.js";

function chunk(type: string, body: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, "latin1");
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
  return Buffer.concat([head, body, tail]);
}

/** RGB PNG (colour type 2, filter 0) from a pixel function. */
function png(width: number, height: number, pixel: (x: number, y: number) => [number, number, number]): Buffer {
  const rows: Buffer[] = [];
  for (let y = 0; y < height; y += 1) {
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x += 1) row.set(pixel(x, y), 1 + x * 3);
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(Buffer.concat(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const PAPER: [number, number, number] = [255, 255, 255];
const HEADER: [number, number, number] = [220, 227, 238];

/** A 320x640 screen like the viewer's: a header band, the white page from row 75 to row 488, then the toolbar band. */
const viewerLike = (): Buffer => png(320, 640, (_x, y) => (y >= 75 && y <= 488 ? PAPER : HEADER));

void describe("findPageRect", () => {
  void it("finds the white band the viewer draws the page in (rows 75 to 488, full width)", () => {
    const page = findPageRect(viewerLike());
    assert.deepEqual(page, { left: 0, top: 75, width: 320, height: 414, method: "screenshot-white-band" });
  });

  void it("agrees with the full-width layout height (320 * 792 / 612 = 414.1) to within a pixel", () => {
    const page = findPageRect(viewerLike());
    assert.ok(page !== undefined);
    assert.ok(Math.abs(page.height - expectedPageHeight(page.width)) < 1);
  });

  void it("keeps the longest white run when a shorter full-width white band is also present", () => {
    const bytes = png(320, 640, (_x, y) => {
      if (y >= 10 && y < 20) return PAPER;
      if (y >= 75 && y <= 488) return PAPER;
      return HEADER;
    });
    const page = findPageRect(bytes);
    assert.ok(page !== undefined);
    assert.equal(page.top, 75);
    assert.equal(page.height, 414);
  });

  void it("keeps a page band with text rows: text away from the edge columns does not split the band", () => {
    const bytes = png(320, 640, (x, y) => {
      if (y >= 75 && y <= 488) {
        if (y >= 100 && y <= 105) return x >= 40 && x <= 280 ? [0, 0, 0] : PAPER;
        if (y >= 130 && y <= 134) return x >= 40 && x <= 200 ? [0, 0, 0] : PAPER;
        return PAPER;
      }
      return HEADER;
    });
    const page = findPageRect(bytes);
    assert.deepEqual(page, { left: 0, top: 75, width: 320, height: 414, method: "screenshot-white-band" });
  });

  void it("keeps the page band when a floating title chip overlaps its top rows away from the edges", () => {
    // The chip spans x 7 to 312 over rows 66 to 114, like the viewer's title chip: a grey border, dark title text.
    // Its text rows and border sit inside the page's top rows, and neither touches the edge columns x = 1 and x = 318.
    const bytes = png(320, 640, (x, y) => {
      const inChip = y >= 66 && y <= 114 && x >= 7 && x <= 312;
      if (inChip) {
        const border = y === 66 || y === 114 || x === 7 || x === 312;
        if (border) return [200, 200, 200];
        if (y >= 80 && y <= 100 && x >= 20 && x <= 300) return [0, 0, 0];
        return PAPER;
      }
      if (y >= 75 && y <= 488) return PAPER;
      return HEADER;
    });
    const page = findPageRect(bytes);
    assert.deepEqual(page, { left: 0, top: 75, width: 320, height: 414, method: "screenshot-white-band" });
    assert.equal(expectedPageHeight(320) - page.height < 1, true);
  });

  void it("returns undefined when no row is mostly white", () => {
    assert.equal(findPageRect(png(64, 64, () => HEADER)), undefined);
  });
});

void describe("linkTapPoint", () => {
  const page: PageRect = { left: 0, top: 75, width: 320, height: 414, method: "screenshot-white-band" };

  void it("puts link 1 (rect 72,717,204,731) at the text it is drawn in: about x 72, y 110", () => {
    // Centre (138, 724): x = 138 * 320 / 612 = 72.2; y = 75 + (792 - 724) * 414 / 792 = 110.5, rounded to 111.
    assert.deepEqual(linkTapPoint(page, [72, 717, 204, 731]), { x: 72, y: 111, inside: true });
  });

  void it("maps the last link (rect 72,381,270,395) to the lower part of the page", () => {
    // Centre (171, 388): x = 171 * 320 / 612 = 89.4 rounded to 89; y = 75 + 404 * 414 / 792 = 286.2 rounded to 286.
    assert.deepEqual(linkTapPoint(page, [72, 381, 270, 395]), { x: 89, y: 286, inside: true });
  });

  void it("flags a point outside the page instead of hiding it", () => {
    // A rect above the MediaBox (y 800 to 810) maps above the top edge of the page: y = 75 - 13 * 414 / 792 = 68.
    const above = linkTapPoint(page, [72, 800, 200, 810]);
    assert.equal(above.inside, false);
    assert.equal(above.y, 68);
  });
});
