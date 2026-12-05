import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { viewerMarkerShown } from "./viewer.js";

const TITLE = "artefact-smoke-fixture";
const PAGES = "Page 1 of 1";
const pkg = "com.chethan616.clearpdf";
const text = (value: string, bounds: string): string =>
  `<android.widget.TextView package="${pkg}" class="android.widget.TextView" text="${value}" content-desc="" clickable="false" displayed="true" bounds="${bounds}" />`;
const wrap = (...nodes: string[]): string => `<hierarchy>${nodes.join("")}</hierarchy>`;

/** Bounds from run 47563998999 `page-source.xml` (header) and the home Recent entry that made the title match twice. */
const HEADER = [text(TITLE, "[76,16][152,35]"), text(PAGES, "[76,35][125,49]")];
const HOME_ENTRY = text(TITLE, "[81,79][215,101]");
const REFUSAL = [text("This one won't open", "[40,200][280,230]"), text("Quick Preview", "[40,20][200,50]")];

void describe("viewerMarkerShown", () => {
  void it("is true for the viewer header alone", () => {
    assert.equal(viewerMarkerShown(wrap(...HEADER), TITLE, PAGES), true);
  });

  void it("is true when a home entry with the same text sits in the tree too (the attempt 2 case)", () => {
    assert.equal(viewerMarkerShown(wrap(HOME_ENTRY, ...HEADER), TITLE, PAGES), true);
    assert.equal(viewerMarkerShown(wrap(...HEADER, HOME_ENTRY), TITLE, PAGES), true);
  });

  void it("is false when only the home entry has the title", () => {
    assert.equal(viewerMarkerShown(wrap(HOME_ENTRY), TITLE, PAGES), false);
  });

  void it("is false when the page count is missing or not under the title", () => {
    assert.equal(viewerMarkerShown(wrap(HEADER[0] ?? ""), TITLE, PAGES), false);
    assert.equal(viewerMarkerShown(wrap(HOME_ENTRY, text(PAGES, "[76,35][125,49]")), TITLE, PAGES), false);
  });

  void it("is false on the refusal screen", () => {
    assert.equal(viewerMarkerShown(wrap(...REFUSAL), TITLE, PAGES), false);
  });
});
