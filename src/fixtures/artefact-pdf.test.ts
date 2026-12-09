import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { buildPdf, FIXTURE_TEXT } from "./artefact-pdf.js";

void describe("buildPdf", () => {
  const pdf = buildPdf();
  const text = pdf.toString("latin1");

  void it("has a header, an end marker and the text run", () => {
    assert.ok(text.startsWith("%PDF-1.4\n"));
    assert.ok(text.endsWith("%%EOF\n"));
    assert.ok(text.includes(`(${FIXTURE_TEXT}) Tj`));
  });

  void it("points every xref entry at its object", () => {
    const table = /xref\n0 (\d+)\n([\s\S]*?)trailer/.exec(text);
    assert.ok(table);
    const count = Number(table[1]);
    const rows = (table[2] ?? "").split("\n").filter((row) => row !== "");
    assert.equal(rows.length, count);
    rows.slice(1).forEach((row, index) => {
      const offset = Number(row.slice(0, 10));
      assert.ok(
        pdf
          .subarray(offset)
          .toString("latin1")
          .startsWith(`${String(index + 1)} 0 obj\n`),
        `object ${String(index + 1)}`,
      );
    });
  });

  void it("points startxref at the xref keyword", () => {
    const at = Number(/startxref\n(\d+)\n/.exec(text)?.[1]);
    assert.ok(pdf.subarray(at).toString("latin1").startsWith("xref\n"));
  });

  void it("declares the stream length it writes", () => {
    const declared = Number(/\/Length (\d+) >>\nstream\n/.exec(text)?.[1]);
    const stream = /stream\n([\s\S]*?)endstream/.exec(text)?.[1] ?? "";
    assert.equal(declared, Buffer.byteLength(stream, "latin1"));
  });

  void it("is byte for byte the same on every call", () => {
    assert.deepEqual(buildPdf(), buildPdf());
  });

  void it("accepts a hyphen in the text (the lane 3 leak sentinel)", () => {
    const sentinel = buildPdf("P3-LEAK-SENTINEL").toString("latin1");
    assert.ok(sentinel.includes("(P3-LEAK-SENTINEL) Tj"));
  });

  void it("refuses text that would need escaping", () => {
    assert.throws(() => buildPdf("a(b)"), /plain set/);
  });
});
