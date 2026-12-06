import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { auditScreen, mergedName, parseTree, walk } from "./audit.js";

const P = "com.example.app";
const node = (attrs: string, inner = ""): string =>
  `<android.view.View package="${P}" enabled="true" ${attrs}>${inner}</android.view.View>`;
const XML = `<?xml version='1.0'?><hierarchy>
${node('clickable="true" text="" content-desc="" bounds="[0,0][96,96]"', `<android.widget.TextView package="${P}" enabled="true" clickable="false" text="Skip" content-desc="" bounds="[10,10][40,40]"/>`)}
${node('clickable="true" text="" content-desc="Back" bounds="[0,100][40,140]"')}
${node('clickable="true" text="" content-desc="" bounds="[0,200][96,296]"')}
${node('clickable="true" text="Far" content-desc="" bounds="[300,600][400,700]"')}
${node('clickable="false" text="plain" content-desc="" bounds="[0,0][1,1]"')}
</hierarchy>`;

void describe("parseTree and mergedName", () => {
  void it("nests children and merges a parent's name from its labelled child", () => {
    const tree = parseTree(XML);
    assert.equal(tree.length, 1);
    const first = tree[0]?.children[0];
    assert.ok(first);
    assert.equal(first.children.length, 1);
    assert.equal(mergedName(first), "Skip");
    assert.equal([...walk(tree)].length, 7);
  });
});

void describe("auditScreen", () => {
  const result = auditScreen(XML, { appPackage: P, densityDpi: 160, width: 320, height: 640 });

  void it("counts interactive nodes and names, strict and merged", () => {
    assert.equal(result.interactive, 4);
    assert.deepEqual(
      result.unnamedMerged.map((i) => i.bounds),
      ["[0,200][96,296]"],
    );
    assert.deepEqual(
      result.unnamedStrict.map((i) => i.bounds),
      ["[0,0][96,96]", "[0,200][96,296]"],
    );
  });

  void it("flags targets below 48 dp (named ones only) and nodes outside the display", () => {
    assert.deepEqual(
      result.small.map((i) => i.name),
      ["Back"],
    );
    assert.deepEqual(
      result.outside.map((i) => i.name),
      ["Far"],
    );
  });

  void it("divides bounds by the density", () => {
    const dense = auditScreen(XML, { appPackage: P, densityDpi: 320, width: 640, height: 1280 });
    assert.equal(dense.items[0]?.widthDp, 48);
    assert.deepEqual(
      dense.small.map((i) => i.name),
      ["Back"],
    );
    assert.throws(() => auditScreen(XML, { appPackage: P, densityDpi: 0, width: 1, height: 1 }));
  });

  void it("ignores another package's nodes", () => {
    assert.equal(
      auditScreen(XML, { appPackage: "other.pkg", densityDpi: 160, width: 320, height: 640 }).interactive,
      0,
    );
  });
});

void describe("auditScreen scoping", () => {
  const view = (attrs: string, inner = ""): string =>
    `<android.view.View package="${P}" enabled="true" ${attrs}>${inner}</android.view.View>`;
  const home = view('clickable="true" text="" content-desc="" bounds="[0,0][40,40]"');
  const viewer = view(
    'clickable="false" text="" content-desc="" bounds="[0,0][320,640]"',
    view('clickable="true" text="" content-desc="Back" bounds="[0,0][48,48]"'),
  );
  const xml = `<hierarchy>${view('clickable="false" text="" content-desc="" bounds="[0,0][320,640]"', home + viewer)}</hierarchy>`;

  void it("audits only the last sibling subtree that holds the anchor (the viewer over the stale home nodes)", () => {
    const all = auditScreen(xml, { appPackage: P, densityDpi: 160, width: 320, height: 640 });
    const scoped = auditScreen(xml, { appPackage: P, densityDpi: 160, width: 320, height: 640, scopeAnchor: "Back" });
    assert.equal(all.interactive, 2);
    assert.equal(scoped.interactive, 1);
    assert.equal(scoped.unnamedMerged.length, 0);
  });

  void it("audits the whole tree when the anchor is absent", () => {
    assert.equal(
      auditScreen(xml, { appPackage: P, densityDpi: 160, width: 320, height: 640, scopeAnchor: "Nope" }).interactive,
      2,
    );
  });
});
