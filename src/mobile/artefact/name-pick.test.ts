import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { type Box, centreOfBox, describePick, type NamePick, pickNamedNode } from "./name-pick.js";

function oneBox(pick: NamePick): Box {
  if (pick.kind !== "one") throw new Error(`expected one match, got ${describePick(pick)}`);
  return pick.box;
}

/** Two nodes named "More options" in the order the viewer dump gives them: the home copy first, then the viewer's button. */
const twoButtons = [
  '<android.widget.Button index="1" class="android.widget.Button" text="" content-desc="More options" clickable="true" bounds="[256,56][304,63]" />',
  '<android.widget.Button index="3" class="android.widget.Button" text="" content-desc="More options" clickable="true" bounds="[264,8][312,56]" />',
].join("\n");

void describe("pickNamedNode", () => {
  void it("picks the viewer's button by the header band (clickable, top above 56)", () => {
    const pick = pickNamedNode(twoButtons, "More options", { clickableOnly: true, band: { maxTop: 56 } });
    assert.deepEqual(oneBox(pick), { left: 264, top: 8, right: 312, bottom: 56 });
    assert.deepEqual(centreOfBox(oneBox(pick)), { x: 288, y: 32 });
  });

  void it("picks the home copy when the band starts at 56 (the viewer closed)", () => {
    const pick = pickNamedNode(twoButtons, "More options", { clickableOnly: true, band: { minTop: 56 } });
    assert.deepEqual(oneBox(pick), { left: 256, top: 56, right: 304, bottom: 63 });
    assert.deepEqual(centreOfBox(oneBox(pick)), { x: 280, y: 60 });
  });

  void it("is ambiguous without a band, and says so rather than picking the first", () => {
    const pick = pickNamedNode(twoButtons, "More options", { clickableOnly: true });
    assert.deepEqual(pick, { kind: "ambiguous", count: 2 });
    assert.equal(describePick(pick), "2 matches, not tapped");
  });

  void it("finds nothing when the name is absent or the band excludes it", () => {
    assert.deepEqual(pickNamedNode(twoButtons, "Print"), { kind: "none" });
    assert.deepEqual(pickNamedNode(twoButtons, "More options", { band: { minTop: 100 } }), { kind: "none" });
  });

  void it("matches the text of a node that has no description, and ignores clickable when not asked", () => {
    const xml =
      '<android.widget.TextView index="0" class="android.widget.TextView" text="Print" clickable="false" bounds="[40,300][120,320]" />';
    assert.equal(oneBox(pickNamedNode(xml, "Print")).top, 300);
    assert.deepEqual(pickNamedNode(xml, "Print", { clickableOnly: true }), { kind: "none" });
  });

  void it("never matches a node with no bounds", () => {
    const xml = '<android.widget.Button text="Print" clickable="true" />';
    assert.deepEqual(pickNamedNode(xml, "Print"), { kind: "none" });
  });
});
