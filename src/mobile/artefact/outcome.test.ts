import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { FORMATS } from "../../fixtures/artefact-hostile.js";
import { classifyOutcome, describeOutcome, ERROR_TEXTS, EXPECTED, matchesExpected } from "./outcome.js";

const node = (text: string, bounds: string): string =>
  `<android.widget.TextView text="${text}" content-desc="" clickable="false" package="p" resource-id="" bounds="${bounds}"/>`;
const viewer = (marker: string, title = "p3af-1-x"): string =>
  `<hierarchy>${node(title, "[76,16][152,35]")}${node(marker, "[76,35][125,49]")}</hierarchy>`;

void describe("classifyOutcome", () => {
  void it("recognises the viewer by a title above a page count or a sheet name", () => {
    assert.deepEqual(classifyOutcome(viewer("Page 1 of 1"), "p3af-1-x"), { kind: "viewer", marker: "Page 1 of 1" });
    assert.deepEqual(classifyOutcome(viewer("Sheet1"), "p3af-1-x"), { kind: "viewer", marker: "Sheet1" });
    assert.deepEqual(classifyOutcome(viewer("Page 1 of 5000"), "p3af-1-x", ["Page 1 of 5000"]), {
      kind: "viewer",
      marker: "Page 1 of 5000",
    });
    assert.deepEqual(classifyOutcome(viewer("Page 1 of 7804"), "p3af-1-x"), {
      kind: "viewer",
      marker: "Page 1 of 7804",
    });
    assert.equal(classifyOutcome(viewer("Page 2 of 5000"), "p3af-1-x").kind, "none");
  });

  void it("does not take a home entry with the same name for the viewer", () => {
    const home = `<hierarchy>${node("p3af-1-x", "[81,79][215,101]")}${node("Page 1 of 1", "[10,300][90,320]")}</hierarchy>`;
    assert.equal(classifyOutcome(home, "p3af-1-x").kind, "none");
  });

  void it("recognises each known error text, and says none for plain home text", () => {
    for (const text of Object.values(ERROR_TEXTS)) {
      const xml = `<hierarchy>${node(`We can't open 'a.xlsx': ${text}`, "[36,474][284,526]")}</hierarchy>`;
      assert.equal(classifyOutcome(xml, "a").kind, "error");
    }
    assert.equal(classifyOutcome(`<hierarchy>${node("Recent", "[0,0][10,10]")}</hierarchy>`, "a").kind, "none");
  });
});

void describe("expected outcomes", () => {
  void it("has an entry for every format and variant, and matches the outcome kind and text", () => {
    for (const format of FORMATS) {
      for (const kind of ["valid", "truncated", "zero-byte", "wrong-type", "oversized"] as const) {
        assert.ok(EXPECTED[format][kind], `${format} ${kind}`);
      }
    }
    assert.equal(matchesExpected({ kind: "viewer", marker: "Page 1 of 1" }, { kind: "viewer" }), true);
    assert.equal(matchesExpected({ kind: "none" }, { kind: "viewer" }), false);
    assert.equal(
      matchesExpected(
        { kind: "error", text: `x ${ERROR_TEXTS.pdfUnreadable}` },
        { kind: "error", contains: ERROR_TEXTS.pdfUnreadable },
      ),
      true,
    );
    assert.equal(
      matchesExpected({ kind: "error", text: "other" }, { kind: "error", contains: ERROR_TEXTS.pdfUnreadable }),
      false,
    );
    assert.match(describeOutcome({ kind: "none" }), /no viewer/);
  });
});
