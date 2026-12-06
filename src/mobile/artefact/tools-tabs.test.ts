import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  actionPill,
  categoryTabs,
  clickableRecords,
  editFieldRecords,
  rawTags,
  scrollableOver,
  toggleCandidates,
} from "./tools-tabs.js";

/** Lines modelled on the Tools dump of run 47682861121 (text and bounds as recorded; attributes trimmed). */
const toolsDump = [
  '<android.view.View index="0" class="android.view.View" text="" scrollable="true" bounds="[0,0][320,640]" />',
  '<android.widget.Button index="0" class="android.widget.Button" text="" content-desc="Back" clickable="true" bounds="[12,36][60,84]" />',
  '<android.widget.TextView index="1" class="android.widget.TextView" text="Tools" scrollable="false" bounds="[22,98][132,152]" />',
  '<android.view.View index="2" class="android.view.View" text="" scrollable="true" bounds="[0,152][320,230]" />',
  '<android.widget.TextView index="0" class="android.widget.TextView" text="All" bounds="[42,181][61,201]" />',
  '<android.widget.TextView index="0" class="android.widget.TextView" text="Read" bounds="[113,181][150,201]" />',
  '<android.widget.TextView index="0" class="android.widget.TextView" text="Create" bounds="[202,181][253,201]" />',
  '<android.widget.TextView index="0" class="android.widget.TextView" text="Edit" bounds="[305,181][320,201]" />',
  '<android.widget.TextView index="1" class="android.widget.TextView" text="Edit PDF" bounds="[32,349][110,379]" />',
  '<android.widget.TextView index="2" class="android.widget.TextView" text="Fill &amp; Sign" bounds="[182,330][274,360]" />',
  '<android.widget.TextView index="3" class="android.widget.TextView" text="New scan" bounds="[32,538][120,568]" />',
].join("\n");

void describe("categoryTabs", () => {
  void it("finds the one row of single-word labels under the title: All, Read, Create, Edit, left to right", () => {
    assert.deepEqual(
      categoryTabs(toolsDump, "Tools").map((n) => n.text),
      ["All", "Read", "Create", "Edit"],
    );
  });

  void it("ignores two-word labels and the title itself", () => {
    const names = categoryTabs(toolsDump, "Tools").map((n) => n.text);
    assert.equal(names.includes("Edit PDF"), false);
    assert.equal(names.includes("Tools"), false);
  });

  void it("returns nothing when the title is absent or there is no row of at least two single words", () => {
    assert.deepEqual(categoryTabs(toolsDump, "Settings"), []);
    const lone = '<android.widget.TextView text="Read" bounds="[113,181][150,201]" />';
    assert.deepEqual(categoryTabs(`<x text="Tools" bounds="[22,98][132,152]" />\n${lone}`, "Tools"), []);
  });

  void it("with no title, returns the first single-word row anywhere on the screen", () => {
    assert.deepEqual(
      categoryTabs(toolsDump, undefined).map((n) => n.text),
      ["All", "Read", "Create", "Edit"],
    );
  });
});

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

/** The set-password screen is not in the run yet. This sample uses only the attribute names the dumps carry. */
const passwordScreen = [
  '<android.widget.EditText class="android.widget.EditText" text="" content-desc="New password" password="true" enabled="true" bounds="[40,120][280,160]" />',
  '<android.widget.EditText class="android.widget.EditText" text="" content-desc="Confirm password" password="true" enabled="true" bounds="[40,200][280,240]" />',
  '<android.view.View class="android.view.View" content-desc="Show password" clickable="true" enabled="true" bounds="[240,130][275,155]" />',
  '<android.view.View class="android.view.View" content-desc="Set password" clickable="true" enabled="false" bounds="[40,300][280,350]" />',
  '<android.widget.TextView class="android.widget.TextView" text="Set password" clickable="false" bounds="[120,315][200,335]" />',
].join("\n");

void describe("editFieldRecords", () => {
  void it("records each editable field's class, name, password flag, enabled flag and bounds; hint is absent here", () => {
    const fields = editFieldRecords(passwordScreen);
    assert.equal(fields.length, 2);
    assert.deepEqual(fields[0], {
      cls: "android.widget.EditText",
      text: "",
      desc: "New password",
      hint: undefined,
      password: true,
      enabled: true,
      bounds: "[40,120][280,160]",
    });
    assert.equal(fields[1]?.desc, "Confirm password");
  });

  void it("reads a hint attribute when the dump has one", () => {
    const hinted = '<android.widget.EditText hint="Enter a password" password="false" bounds="[0,0][10,10]" />';
    assert.equal(editFieldRecords(hinted)[0]?.hint, "Enter a password");
  });
});

void describe("clickableRecords and toggleCandidates", () => {
  void it("lists every clickable node with its name, enabled flag and box", () => {
    const names = clickableRecords(passwordScreen).map((c) => [c.name, c.enabled]);
    assert.deepEqual(names, [
      ["Show password", true],
      ["Set password", false],
    ]);
  });

  void it("returns the clickable nodes that overlap a field, and not the fields themselves", () => {
    const names = toggleCandidates(passwordScreen).map((c) => c.name);
    assert.deepEqual(names, ["Show password"]);
  });
});

void describe("actionPill", () => {
  void it("returns the first named clickable below the lowest field, with its enabled flag", () => {
    const pill = actionPill(passwordScreen);
    assert.ok(pill);
    assert.equal(pill.name, "Set password");
    assert.equal(pill.enabled, false);
  });

  void it("is undefined with no field on the screen", () => {
    assert.equal(actionPill(toolsDump), undefined);
  });
});

void describe("rawTags", () => {
  void it("decodes entities in attribute values", () => {
    assert.equal(rawTags('<x text="Fill &amp; Sign" />')[0]?.attrs["text"], "Fill & Sign");
  });
});
