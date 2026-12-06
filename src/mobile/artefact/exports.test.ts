import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { exportedPdfRows, savedAsName } from "./exports.js";
import type { MediaRow } from "./mediastore.js";

const row = (id: string, name: string): MediaRow => ({
  id,
  name,
  size: 1,
  relativePath: "Download/",
  owner: undefined,
  mime: "",
});

void describe("exportedPdfRows", () => {
  const prefix = "p3af-1-race-001-";
  void it("counts only our PDFs, including a system-made ` (1)` copy", () => {
    const added = [
      row("1", `${prefix}a.docx`),
      row("2", `${prefix}a.pdf`),
      row("3", `${prefix}a (1).pdf`),
      row("4", "someone-else.pdf"),
      row("5", `${prefix}a.PDF`),
    ];
    assert.deepEqual(
      exportedPdfRows(added, prefix).map((r) => r.id),
      ["2", "3", "5"],
    );
  });

  void it("returns nothing for a prefix that is not a QA prefix", () => {
    assert.deepEqual(exportedPdfRows([row("1", "x.pdf")], ""), []);
    assert.deepEqual(exportedPdfRows([row("1", "x.pdf")], "x"), []);
  });
});

void describe("savedAsName", () => {
  void it("reads the name from the confirmation text", () => {
    assert.equal(savedAsName("Saved as p3af-1-x.pdf in Downloads (7.8 KB)"), "p3af-1-x.pdf");
    assert.equal(savedAsName("Saved as in Downloads"), undefined);
    assert.equal(savedAsName("Recent"), undefined);
  });
});
