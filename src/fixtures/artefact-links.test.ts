import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { buildLinkPdf, LINK_SPECS, LONG_URI, LONG_URI_LENGTH, layoutLinks, pdfString } from "./artefact-links.js";

/** Reads every /URI literal back and undoes the escaping, so the round trip is checked, not just the bytes. */
function uriValues(text: string): string[] {
  return [...text.matchAll(/\/URI \(((?:\\.|[^\\)])*)\)/g)].map((m) => (m[1] ?? "").replace(/\\(.)/g, "$1"));
}

const { pdf, links } = buildLinkPdf();
const text = pdf.toString("latin1");

void describe("buildLinkPdf", () => {
  void it("has a header and an end marker", () => {
    assert.ok(text.startsWith("%PDF-1.4\n"));
    assert.ok(text.endsWith("%%EOF\n"));
  });

  void it("has one /Annots array listing one /Link annotation per link", () => {
    assert.equal(text.split("/Annots [").length - 1, 1);
    const listed =
      /\/Annots \[([^\]]*)\]/
        .exec(text)?.[1]
        ?.trim()
        .split(" 0 R")
        .filter((s) => s !== "") ?? [];
    assert.equal(listed.length, LINK_SPECS.length);
    assert.equal(text.split("/Subtype /Link").length - 1, LINK_SPECS.length);
    assert.equal(text.split("/S /URI").length - 1, LINK_SPECS.length);
  });

  void it("gives every link the URI it was built from, escaped and read back unchanged", () => {
    assert.deepEqual(
      uriValues(text),
      LINK_SPECS.map((s) => s.uri),
    );
  });

  void it("escapes the parentheses of javascript:alert(1) and keeps the % of the tel link", () => {
    assert.ok(text.includes("(javascript:alert\\(1\\))"));
    assert.ok(text.includes("(tel:*%2306%23)"));
  });

  void it("writes the 3000-character https link whole", () => {
    assert.equal(LONG_URI.length, LONG_URI_LENGTH);
    assert.ok(text.includes(`(${LONG_URI})`));
    assert.ok(uriValues(text).includes(LONG_URI));
  });

  void it("exports a rect per link, well formed, with the label's baseline inside it", () => {
    assert.equal(links.length, LINK_SPECS.length);
    links.forEach((link) => {
      const [x1, y1, x2, y2] = link.rect;
      assert.ok(x1 < x2 && y1 < y2, `rect of ${link.uri}`);
      const baseline = Number(
        new RegExp(`\\s(\\d+) Td \\(${escapeRe(pdfString(link.label).slice(1, -1))}\\)`).exec(text)?.[1],
      );
      assert.ok(y1 < baseline && baseline < y2, `baseline of ${link.label}`);
    });
    assert.deepEqual(
      layoutLinks().map((l) => l.rect),
      links.map((l) => l.rect),
    );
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

  void it("points startxref at the xref keyword and declares the stream length it writes", () => {
    const at = Number(/startxref\n(\d+)\n/.exec(text)?.[1]);
    assert.ok(pdf.subarray(at).toString("latin1").startsWith("xref\n"));
    const declared = Number(/\/Length (\d+) >>\nstream\n/.exec(text)?.[1]);
    const stream = /stream\n([\s\S]*?)endstream/.exec(text)?.[1] ?? "";
    assert.equal(declared, Buffer.byteLength(stream, "latin1"));
  });

  void it("is byte for byte the same on every call", () => {
    assert.deepEqual(buildLinkPdf().pdf, pdf);
  });

  void it("refuses an empty link list", () => {
    assert.throws(() => buildLinkPdf([]), /no links/);
  });
});

void describe("pdfString", () => {
  void it("escapes parentheses and backslash and wraps the value", () => {
    assert.equal(pdfString("a(b)\\c"), "(a\\(b\\)\\\\c)");
  });

  void it("refuses text outside printable ASCII", () => {
    assert.throws(() => pdfString("a\nb"), /printable ASCII/);
    assert.throws(() => pdfString("café"), /printable ASCII/);
  });
});

function escapeRe(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
