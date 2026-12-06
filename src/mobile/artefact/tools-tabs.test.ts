import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { categoryTabs, largestScrollable, securityNames } from "./tools-tabs.js";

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

  void it("returns nothing when there is no title or no row of at least two single words", () => {
    assert.deepEqual(categoryTabs(toolsDump, "Settings"), []);
    const lone = '<android.widget.TextView text="Read" bounds="[113,181][150,201]" />';
    assert.deepEqual(categoryTabs(`<x text="Tools" bounds="[22,98][132,152]" />\n${lone}`, "Tools"), []);
  });
});

void describe("largestScrollable", () => {
  void it("returns the full-screen root, not the smaller tab row", () => {
    assert.deepEqual(largestScrollable(toolsDump), { left: 0, top: 0, right: 320, bottom: 640 });
  });

  void it("returns undefined when nothing scrolls", () => {
    assert.equal(largestScrollable('<x scrollable="false" bounds="[0,0][320,640]" />'), undefined);
  });
});

void describe("securityNames", () => {
  void it("keeps the names that could belong to a password, protection, lock or encryption flow", () => {
    assert.deepEqual(securityNames(["Edit PDF", "Set password", "Protect PDF", "Unlock", "Encrypt", "Combine files"]), [
      "Set password",
      "Protect PDF",
      "Unlock",
      "Encrypt",
    ]);
  });
});
