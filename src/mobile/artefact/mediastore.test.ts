import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { deleteRow, diffSnapshots, parseRows, removableRow, type MediaRow } from "./mediastore.js";

const OUT = [
  "Row: 0 _id=33, _display_name=artefact-smoke-fixture.pdf, _size=589, relative_path=Download/, owner_package_name=NULL, mime_type=application/pdf",
  "Row: 1 _id=34, _display_name=p3af-1-edit-001-out.docx, _size=2048, relative_path=Download/, owner_package_name=com.chethan616.clearpdf, mime_type=application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "Row: 2 _id=35, _display_name=a, b.pdf, _size=NULL, relative_path=NULL, owner_package_name=NULL, mime_type=NULL",
  "No result found.",
].join("\n");

void describe("parseRows", () => {
  void it("reads rows, NULL as undefined, and a comma in a name", () => {
    const rows = parseRows(OUT);
    assert.equal(rows.length, 3);
    assert.deepEqual(rows[0], {
      id: "33",
      name: "artefact-smoke-fixture.pdf",
      size: 589,
      relativePath: "Download/",
      owner: undefined,
      mime: "application/pdf",
    });
    assert.equal(rows[1]?.owner, "com.chethan616.clearpdf");
    const third = rows[2];
    assert.ok(third);
    assert.equal(third.name, "a, b.pdf");
    assert.equal(third.size, undefined);
  });

  void it("gives no rows for a no-result message", () => {
    assert.deepEqual(parseRows("No result found.\n"), []);
    assert.deepEqual(parseRows(""), []);
  });
});

void describe("diffSnapshots and removableRow", () => {
  const rows = parseRows(OUT);
  const before = new Map<string, MediaRow>([["33", rows[0] as MediaRow]]);
  const after = new Map<string, MediaRow>(rows.map((r) => [r.id, r]));
  const diff = diffSnapshots(before, after);

  void it("finds added, removed and changed rows", () => {
    assert.deepEqual(
      diff.added.map((r) => r.id),
      ["34", "35"],
    );
    assert.equal(diff.removed.length, 0);
    assert.deepEqual(
      diffSnapshots(after, before).removed.map((r) => r.id),
      ["34", "35"],
    );
    const grown = new Map(after).set("33", { ...(rows[0] as MediaRow), size: 600 });
    assert.deepEqual(
      diffSnapshots(after, grown).changed.map((r) => r.id),
      ["33"],
    );
  });

  void it("allows removal only of new rows owned by the app or carrying the prefix", () => {
    const app = "com.chethan616.clearpdf";
    assert.equal(removableRow(rows[1] as MediaRow, app, "p3af-9-x-", diff.added), true);
    assert.equal(removableRow(rows[0] as MediaRow, app, "p3af-1-", diff.added), false);
    assert.equal(removableRow(rows[2] as MediaRow, app, "p3af-1-", diff.added), false);
    const sentinel: MediaRow = { ...(rows[2] as MediaRow), id: "40", name: "p3af-1-file-001-a.pdf" };
    assert.equal(removableRow(sentinel, app, "p3af-1-file-001-", [sentinel]), true);
    assert.equal(removableRow(sentinel, app, "p3af-1-file-001-", []), false);
    assert.equal(removableRow(sentinel, app, "other-", [sentinel]), false);
  });

  void it("refuses to delete a non-numeric row id", async () => {
    await assert.rejects(deleteRow(() => Promise.resolve(""), "1; rm"));
  });
});
