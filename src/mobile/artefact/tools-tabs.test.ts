import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { rawTags, scrollableOver } from "./tools-tabs.js";

/** The viewer's menu as run 47686809379 gives its scroll view (bounds exact) and one menu row. */
const menu = [
  '<android.widget.ScrollView class="android.widget.ScrollView" scrollable="true" bounds="[72,12][308,492]" />',
  '<android.view.View class="android.view.View" clickable="true" bounds="[72,179][308,220]" />',
  '<android.widget.TextView class="android.widget.TextView" text="Print" clickable="false" bounds="[88,193][273,212]" />',
  '<android.widget.Button class="android.widget.Button" clickable="true" scrollable="false" bounds="[0,0][320,640]" />',
].join("\n");

void describe("scrollableOver", () => {
  void it("returns the scroll view that overlaps the menu row", () => {
    assert.deepEqual(scrollableOver(menu, { left: 72, top: 179, right: 308, bottom: 220 }), {
      left: 72,
      top: 12,
      right: 308,
      bottom: 492,
    });
  });

  void it("returns undefined when no scrollable node overlaps the rows, and ignores non-scrollable nodes", () => {
    assert.equal(scrollableOver(menu, { left: 0, top: 600, right: 10, bottom: 620 }), undefined);
    assert.equal(
      scrollableOver('<x scrollable="false" bounds="[0,0][320,640]" />', { left: 0, top: 0, right: 1, bottom: 1 }),
      undefined,
    );
  });

  void it("prefers the larger of two overlapping scrollables", () => {
    const two = `${menu}\n<x scrollable="true" bounds="[80,100][200,200]" />`;
    assert.deepEqual(scrollableOver(two, { left: 90, top: 150, right: 100, bottom: 160 }), {
      left: 72,
      top: 12,
      right: 308,
      bottom: 492,
    });
  });
});

void describe("rawTags", () => {
  void it("decodes entities in attribute values", () => {
    assert.equal(rawTags('<x text="Fill &amp; Sign" />')[0]?.attrs["text"], "Fill & Sign");
  });
});
