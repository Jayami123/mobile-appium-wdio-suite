import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  type Box,
  centreOfBox,
  clickableParentOfText,
  describeParent,
  describePick,
  type NamePick,
  type ParentPick,
  pickNamedNode,
} from "./name-pick.js";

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

/**
 * The confirm dialog of the link prompt, as the run 47686809379 dump gives it (bounds exact). The Open and Cancel TextViews are
 * not clickable; their clickable Views are the containers. The full-screen clickable root must lose to the smaller View.
 */
function asOne(pick: ParentPick): Extract<ParentPick, { kind: "one" }> {
  if (pick.kind !== "one") throw new Error(`expected one parent, got ${describeParent(pick)}`);
  return pick;
}

const dialog = [
  '<android.view.View index="0" class="android.view.View" text="" clickable="true" bounds="[0,0][320,640]" />',
  '<android.widget.TextView index="0" class="android.widget.TextView" text="Open web page" clickable="false" bounds="[46,277][224,310]" />',
  '<android.view.View index="2" class="android.view.View" text="" clickable="true" bounds="[107,380][195,428]" />',
  '<android.widget.TextView index="0" class="android.widget.TextView" text="Cancel" clickable="false" bounds="[133,395][179,414]" />',
  '<android.view.View index="3" class="android.view.View" text="" clickable="true" bounds="[195,380][274,428]" />',
  '<android.widget.TextView index="0" class="android.widget.TextView" text="Open" clickable="false" bounds="[221,395][258,414]" />',
].join("\n");

void describe("clickableParentOfText", () => {
  void it("picks the smallest clickable View that contains the Open TextView, not the full-screen root", () => {
    const pick = asOne(clickableParentOfText(dialog, "Open"));
    assert.deepEqual(pick.box, { left: 195, top: 380, right: 274, bottom: 428 });
    assert.deepEqual(centreOfBox(pick.box), { x: 235, y: 404 });
    assert.equal(describeParent(pick), "clickable parent at [195,380][274,428]");
  });

  void it("picks the Cancel View the same way", () => {
    const pick = asOne(clickableParentOfText(dialog, "Cancel"));
    assert.deepEqual(pick.box, { left: 107, top: 380, right: 195, bottom: 428 });
    assert.deepEqual(centreOfBox(pick.box), { x: 151, y: 404 });
  });

  void it("matches the exact text only, so Open does not match Open web page", () => {
    const pick = asOne(clickableParentOfText(dialog, "Open web page"));
    assert.equal(pick.parent.text, "");
    assert.equal(pick.parent.clickable, true);
    assert.deepEqual(clickableParentOfText(dialog, "Ope"), { kind: "none" });
  });

  void it("is none when the text is absent, and when no clickable node contains it", () => {
    assert.deepEqual(clickableParentOfText(dialog, "Save"), { kind: "none" });
    const bare = '<android.widget.TextView text="Open" clickable="false" bounds="[221,395][258,414]" />';
    assert.deepEqual(clickableParentOfText(bare, "Open"), { kind: "none" });
    assert.equal(describeParent({ kind: "none" }), "no clickable parent, not tapped");
  });

  void it("is ambiguous when the text occurs twice, and never picks one of them", () => {
    const twice = `${dialog}\n<android.widget.TextView text="Open" bounds="[10,10][40,30]" />`;
    assert.deepEqual(clickableParentOfText(twice, "Open"), { kind: "ambiguous", count: 2 });
  });

  void it("is ambiguous when two clickable containers tie for the smallest area", () => {
    const tie = [
      '<android.view.View clickable="true" bounds="[195,380][274,428]" />',
      '<android.view.View clickable="true" bounds="[195,380][274,428]" />',
      '<android.widget.TextView text="Open" clickable="false" bounds="[221,395][258,414]" />',
    ].join("\n");
    assert.deepEqual(clickableParentOfText(tie, "Open"), { kind: "ambiguous", count: 2 });
  });
});

/**
 * The viewer's "More tools" button, as the run 47688529077 dump gives it (bounds exact): a View whose content description
 * is the name, with no text; its clickable parent View has the same bounds. The full-screen clickable root must lose.
 */
void describe("clickableParentOfText on a content description (More tools)", () => {
  const moreTools = [
    '<android.view.View index="0" class="android.view.View" text="" content-desc="" clickable="true" bounds="[0,0][1080,2400]" />',
    '<android.view.View index="1" class="android.view.View" text="" content-desc="More tools" clickable="false" bounds="[260,578][308,626]" />',
    '<android.view.View index="2" class="android.view.View" text="" content-desc="" clickable="true" bounds="[260,578][308,626]" />',
  ].join("\n");

  void it("picks the clickable parent with the same bounds as the content-description View", () => {
    const pick = asOne(clickableParentOfText(moreTools, "More tools"));
    assert.deepEqual(pick.box, { left: 260, top: 578, right: 308, bottom: 626 });
    assert.deepEqual(centreOfBox(pick.box), { x: 284, y: 602 });
    assert.equal(pick.parent.clickable, true);
  });

  void it("matches the content description exactly, not a prefix of it", () => {
    assert.deepEqual(clickableParentOfText(moreTools, "More"), { kind: "none" });
  });

  void it("is ambiguous when two nodes carry the same content description", () => {
    const twice = `${moreTools}\n<android.view.View content-desc="More tools" clickable="false" bounds="[10,10][20,20]" />`;
    assert.deepEqual(clickableParentOfText(twice, "More tools"), { kind: "ambiguous", count: 2 });
  });

  void it("is ambiguous when the described node is itself clickable beside an equal-sized parent (fails closed)", () => {
    const self = [
      '<android.view.View clickable="true" bounds="[0,0][1080,2400]" />',
      '<android.view.View content-desc="More tools" clickable="true" bounds="[260,578][308,626]" />',
      '<android.view.View clickable="true" bounds="[260,578][308,626]" />',
    ].join("\n");
    assert.deepEqual(clickableParentOfText(self, "More tools"), { kind: "ambiguous", count: 2 });
  });
});
