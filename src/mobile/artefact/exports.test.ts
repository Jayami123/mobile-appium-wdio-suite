import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { exportCountFailure, exportedPdfRows, savedAsName } from "./exports.js";
import { DefectGone, expectDefect } from "./known-bug.js";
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

/** The inversion for P3-AF-BUG-002: the known-bug test passes when two files are made and FAILS when there is one. */
void describe("the P3-AF-BUG-002 known-bug test (expectDefect around exportCountFailure)", () => {
  const labelled = (rows: string[], files: string[]) => (): Promise<void> => {
    const reason = exportCountFailure(rows, files);
    return reason === undefined ? Promise.resolve() : Promise.reject(new Error(reason));
  };
  // The two names seen in run 47613760281 (`run/actions.log` of artifact p3-af-l1-af-l1-race-47613760281).
  const observed = ["p3af-47613760281-race-001-clicks.pdf", "p3af-47613760281-race-001-clicks (1).pdf"];

  void it("reports a reason for two files, for none, and for a row without a file", () => {
    assert.match(exportCountFailure(observed, observed) ?? "", /saw 2 MediaStore row\(s\)/);
    assert.match(exportCountFailure([], []) ?? "", /saw 0/);
    assert.match(exportCountFailure(["a.pdf"], []) ?? "", /saw 1 MediaStore row\(s\) \[a\.pdf\] and 0 file/);
    assert.equal(exportCountFailure(["a.pdf"], ["a.pdf"]), undefined);
  });

  void it("passes when two files are made (the bug is observed)", async () => {
    await expectDefect("P3-AF-BUG-002", "run 47613760281", labelled(observed, observed), () => undefined);
  });

  void it("FAILS with DefectGone when exactly one file is made (the bug is not observed)", async () => {
    await assert.rejects(
      expectDefect("P3-AF-BUG-002", "run 47613760281", labelled(["a.pdf"], ["a.pdf"]), () => undefined),
      (error: unknown) => error instanceof DefectGone && /P3-AF-BUG-002 no longer reproduces/.test(error.message),
    );
  });
});
