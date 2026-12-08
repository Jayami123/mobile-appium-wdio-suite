import { strict as assert } from "node:assert";
import { crc32, deflateSync } from "node:zlib";
import { describe, it } from "node:test";
import { cardBounds, judge, scaledDistance } from "./thumbnail.js";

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

void describe("opentodo thumbnail comparison", () => {
  void it("reads the card box from a page source node with bounds", () => {
    const source =
      '<hierarchy><node class="android.view.View" bounds="[0,0][1080,2400]"/>' +
      '<node resource-id="x:id/task_card_thumbnail" bounds="[80,300][1000,1900]"/></hierarchy>';
    assert.deepEqual(cardBounds(source, /task_card_thumbnail/), { left: 80, top: 300, right: 1000, bottom: 1900 });
    assert.equal(cardBounds(source, /absent/), undefined);
  });

  void it("is zero for an identical reference and larger for a different one", () => {
    const capture = png(8, 8, (x) => (x < 4 ? [200, 10, 10] : [10, 10, 200]));
    const box = { left: 0, top: 0, right: 8, bottom: 8 };
    assert.equal(scaledDistance(capture, box, capture), 0);
    const other = png(8, 8, () => [0, 255, 0]);
    assert.ok(scaledDistance(capture, box, other) > 100);
  });

  void it("scales the reference to the box before comparing", () => {
    // The reference is the capture doubled in each direction (every pixel a 2x2 block). Scaled down to the 8x8 box it is the
    // capture again, so the distance is zero; the same reference compared with the wrong box is not.
    const capture = png(8, 8, (x) => (x < 4 ? [200, 10, 10] : [10, 10, 200]));
    const reference = png(16, 16, (x) => (x < 8 ? [200, 10, 10] : [10, 10, 200]));
    assert.equal(scaledDistance(capture, { left: 0, top: 0, right: 8, bottom: 8 }, reference), 0);
    assert.ok(scaledDistance(capture, { left: 0, top: 0, right: 4, bottom: 8 }, reference) > 0);
  });

  void it("refuses a box outside the capture", () => {
    const capture = png(4, 4, () => [0, 0, 0]);
    assert.throws(() => scaledDistance(capture, { left: 0, top: 0, right: 5, bottom: 4 }, capture), /outside/);
  });

  void it("judges the closer reference and requires the control to be farther than it", () => {
    assert.deepEqual(judge({ before: 10, blank: 40, control: 90 }), { closer: "before", discriminates: true });
    assert.deepEqual(judge({ before: 50, blank: 20, control: 30 }), { closer: "blank", discriminates: true });
    assert.deepEqual(judge({ before: 50, blank: 20, control: 15 }), { closer: "blank", discriminates: false });
  });
});
