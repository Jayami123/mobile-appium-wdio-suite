import { strict as assert } from "node:assert";
import { crc32, deflateSync } from "node:zlib";
import { describe, it } from "node:test";
import { checkRendered, NON_BLANK_THRESHOLD } from "./render.js";

function png(width: number, height: number, dark: (x: number, y: number) => boolean): Buffer {
  const stride = width * 4;
  const rows = Buffer.alloc(height * (stride + 1), 255);
  for (let y = 0; y < height; y += 1) {
    rows[y * (stride + 1)] = 0;
    for (let x = 0; x < width; x += 1) {
      const at = y * (stride + 1) + 1 + x * 4;
      const value = dark(x, y) ? 0 : 255;
      rows.set([value, value, value, 255], at);
    }
  }
  const chunk = (type: string, body: Buffer): Buffer => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length, 0);
    head.write(type, 4, "latin1");
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
    return Buffer.concat([head, body, tail]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

void describe("checkRendered", () => {
  void it("calls a blank page not rendered", () => {
    const result = checkRendered(png(320, 640, () => false));
    assert.equal(result.stats.nonBackground, 0);
    assert.equal(result.rendered, false);
  });

  void it("calls a page with a line of dark text rendered", () => {
    // A 300x12 px dark run inside the page region: about 1.5 % of it, like the measured 0.0255 order of size.
    const result = checkRendered(png(320, 640, (x, y) => y >= 250 && y < 262 && x >= 10 && x < 310));
    assert.ok(result.stats.nonBackground > NON_BLANK_THRESHOLD);
    assert.equal(result.rendered, true);
  });

  void it("ignores marks outside the page region", () => {
    assert.equal(checkRendered(png(320, 640, (_x, y) => y >= 600)).rendered, false);
  });
});
