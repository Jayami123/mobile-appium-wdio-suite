import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { deflateSync } from "node:zlib";
import {
  type A11yNode,
  displaySize,
  interactive,
  nameOf,
  outsideDisplay,
  parseBounds,
  parseNodes,
  smallTargets,
  spacingExceptionApplies,
  unnamed,
} from "./a11y-audit.js";
import { boxContrast, contrastRatio, diffFraction } from "./contrast.js";
import { parseDensity, parseSize } from "./display.js";

const SOURCE = `<?xml version='1.0'?><hierarchy index="0" class="hierarchy" rotation="0" width="320" height="640">
<android.widget.Button class="android.widget.Button" package="app.opentodo" text="Add task" clickable="true" checkable="false" enabled="true" bounds="[244,568][308,632]" />
<android.widget.Button class="android.widget.Button" package="app.opentodo" text="" clickable="true" checkable="false" enabled="true" bounds="[10,10][30,30]" />
<android.widget.TextView class="android.widget.TextView" package="app.opentodo" text="Today" clickable="false" checkable="false" enabled="true" bounds="[20,76][95,110]" />
<android.widget.Button class="android.widget.Button" package="other" text="x" clickable="true" checkable="false" enabled="true" bounds="[0,0][400,40]" />
</hierarchy>`;

function png(width: number, height: number, pixel: (x: number, y: number) => [number, number, number]): Uint8Array {
  const raw = Buffer.alloc(height * (width * 3 + 1));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = pixel(x, y);
      const at = y * (width * 3 + 1) + 1 + x * 3;
      raw[at] = r;
      raw[at + 1] = g;
      raw[at + 2] = b;
    }
  }
  const chunk = (type: string, body: Buffer): Buffer => {
    const out = Buffer.alloc(12 + body.length);
    out.writeUInt32BE(body.length, 0);
    out.write(type, 4, "latin1");
    body.copy(out, 8);
    return out; // the CRC is not checked by the reader
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

void describe("a11y audit", () => {
  const nodes = parseNodes(SOURCE);
  void it("parses bounds and nodes", () => {
    assert.deepEqual(parseBounds("[1,2][3,4]"), { left: 1, top: 2, right: 3, bottom: 4 });
    assert.equal(parseBounds("x"), undefined);
    assert.equal(nodes.length, 4);
    assert.deepEqual(displaySize(SOURCE), { width: 320, height: 640 });
  });
  void it("finds interactive nodes of the app only, and the unnamed one", () => {
    const ia = interactive(nodes, "app.opentodo");
    assert.equal(ia.length, 2);
    assert.deepEqual(
      unnamed(ia).map((n) => nameOf(n)),
      [""],
    );
  });
  void it("flags targets under 48 dp by density", () => {
    const ia = interactive(nodes, "app.opentodo");
    assert.equal(smallTargets(ia, 160).length, 1);
    assert.equal(smallTargets(ia, 320).length, 2); // at 320 dpi 64 px is 32 dp
  });
  void it("finds nodes outside the display", () => {
    assert.equal(outsideDisplay(nodes, { width: 320, height: 640 }).length, 1);
  });
});

void describe("WCAG 2.5.8 spacing exception", () => {
  const node = (l: number, t: number, r: number, b: number): A11yNode => ({
    cls: "android.widget.Button",
    text: "x",
    desc: "",
    hint: "",
    clickable: true,
    checkable: false,
    enabled: true,
    bounds: { left: l, top: t, right: r, bottom: b },
    pkg: "app.opentodo",
  });
  void it("applies to an isolated small target and not to one next to another target", () => {
    const small = node(100, 400, 200, 418);
    assert.equal(spacingExceptionApplies(small, [small, node(0, 566, 320, 632)], 160), true);
    assert.equal(spacingExceptionApplies(small, [small, node(100, 415, 200, 475)], 160), false);
    assert.equal(spacingExceptionApplies(small, [small, node(120, 410, 140, 420)], 160), false);
  });
});

void describe("contrast and diff", () => {
  void it("ratio of black on white is 21", () => {
    assert.equal(Math.round(contrastRatio([0, 0, 0], [255, 255, 255])), 21);
  });
  void it("samples a box: dark text on a light background", () => {
    const image = png(20, 20, (x, y) => (x > 5 && x < 8 && y > 5 && y < 15 ? [20, 20, 20] : [250, 250, 250]));
    const r = boxContrast(image, { left: 0, top: 0, right: 20, bottom: 20 });
    assert.ok(r.ratio > 15);
    assert.deepEqual(r.bg, [250, 250, 250]);
    assert.equal(
      boxContrast(
        png(4, 4, () => [9, 9, 9]),
        { left: 0, top: 0, right: 4, bottom: 4 },
      ).ratio,
      1,
    );
  });
  void it("diff counts changed pixels and honours the mask", () => {
    const a = png(10, 10, () => [0, 0, 0]);
    const b = png(10, 10, (x, y) => (x < 2 && y < 2 ? [255, 255, 255] : [0, 0, 0]));
    assert.equal(diffFraction(a, b), 0.04);
    assert.equal(diffFraction(a, b, [{ left: 0, top: 0, right: 2, bottom: 2 }]), 0);
    assert.throws(
      () =>
        diffFraction(
          a,
          png(5, 5, () => [0, 0, 0]),
        ),
      /sizes differ/,
    );
  });
});

void describe("display parsers", () => {
  void it("reads density and size, preferring an override", () => {
    assert.equal(parseDensity("Physical density: 160\nOverride density: 240"), 240);
    assert.equal(parseDensity("Physical density: 160"), 160);
    assert.equal(parseDensity("x"), undefined);
    assert.deepEqual(parseSize("Physical size: 320x640"), { width: 320, height: 640 });
  });
});
