import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { docxHasText, buildDocx, buildPptx, buildXlsx } from "./artefact-ooxml.js";
import {
  buildDocxBomb,
  buildManyPagesPdf,
  buildOversizedPdf,
  buildValid,
  FORMATS,
  hostileVariant,
  MAX_OVERSIZE_BYTES,
  oversizeBytes,
  truncate,
} from "./artefact-hostile.js";
import { checkPdf } from "./artefact-pdf-check.js";
import { buildPdf } from "./artefact-pdf.js";
import { checkZip, readZipEntry } from "./artefact-zip.js";

void describe("OOXML builders", () => {
  void it("write valid, reproducible zips with the content-types and relationship parts", () => {
    for (const [name, make] of [
      ["docx", buildDocx],
      ["xlsx", buildXlsx],
      ["pptx", buildPptx],
    ] as const) {
      const a = make();
      assert.ok(a.equals(make()), name);
      const verdict = checkZip(a);
      assert.equal(verdict.valid, true, `${name}: ${verdict.reason}`);
      assert.ok(verdict.entries.includes("[Content_Types].xml"), name);
      assert.ok(verdict.entries.includes("_rels/.rels"), name);
    }
  });

  void it("docxHasText finds the text, and says false when it is absent or the file is not a docx", () => {
    const docx = buildDocx(["first paragraph", "SECOND ONE"]);
    assert.equal(docxHasText(docx, "SECOND ONE"), true);
    assert.equal(docxHasText(docx, "third"), false);
    assert.equal(docxHasText(truncate(docx), "SECOND ONE"), false);
    assert.equal(docxHasText(Buffer.alloc(0), "x"), false);
    assert.equal(docxHasText(buildPdf(), "x"), false);
  });

  void it("refuses text outside the plain set", () => {
    assert.throws(() => buildDocx(["<script>"]));
  });
});

void describe("checkPdf", () => {
  void it("accepts the smoke fixture, the oversized PDF and a many-page PDF", () => {
    assert.equal(checkPdf(buildPdf()).valid, true);
    assert.equal(checkPdf(buildOversizedPdf(2 * 1024 * 1024)).valid, true);
    const many = buildManyPagesPdf(5000);
    const verdict = checkPdf(many);
    assert.equal(verdict.valid, true, verdict.reason);
  });

  void it("says invalid for empty, truncated, wrong type and a damaged xref offset", () => {
    const pdf = buildPdf();
    assert.equal(checkPdf(Buffer.alloc(0)).valid, false);
    assert.equal(checkPdf(truncate(pdf)).valid, false);
    assert.equal(checkPdf(buildDocx()).valid, false);
    const damaged = Buffer.from(pdf);
    const at = damaged.indexOf("0000000009");
    assert.ok(at > 0);
    damaged.write("0000000012", at, "latin1");
    assert.equal(checkPdf(damaged).valid, false);
  });

  void it("accepts a cross-reference stream by its object, and names the kind", () => {
    const body = "%PDF-1.5\n1 0 obj\n<< /Type /XRef /Size 2 >>\nstream\n\nendstream\nendobj\nstartxref\n9\n%%EOF\n";
    const verdict = checkPdf(Buffer.from(body, "latin1"));
    assert.equal(verdict.valid, true);
    assert.equal(verdict.kind, "xref-stream");
    const notXref = body.replace("/XRef", "/Other");
    assert.equal(checkPdf(Buffer.from(notXref, "latin1")).valid, false);
  });
});

void describe("hostile variants", () => {
  void it("builds truncated, zero-byte and wrong-type files for every format", () => {
    for (const format of FORMATS) {
      const valid = buildValid(format);
      const cut = hostileVariant(format, "truncated", 0);
      assert.equal(cut?.bytes.length, valid.length >> 1);
      assert.equal(hostileVariant(format, "zero-byte", 0)?.bytes.length, 0);
      const wrong = hostileVariant(format, "wrong-type", 0);
      assert.ok(wrong);
      // The bytes are a well-formed file of the other type: a DOCX behind a .pdf name, a PDF behind the others.
      assert.equal(format === "pdf" ? checkZip(wrong.bytes).valid : checkPdf(wrong.bytes).valid, true);
      assert.equal(wrong.suffix, `wrong-type.${format}`);
    }
  });

  void it("sizes the oversized file from the free space: 20 %, at most 64 MiB, none when too small", () => {
    assert.equal(oversizeBytes(10 * 1024 * 1024 * 1024), MAX_OVERSIZE_BYTES);
    assert.equal(oversizeBytes(100 * 1024 * 1024), 20 * 1024 * 1024);
    assert.equal(oversizeBytes(4 * 1024 * 1024), undefined);
    assert.equal(oversizeBytes(0), undefined);
    assert.equal(oversizeBytes(Number.NaN), undefined);
    assert.equal(hostileVariant("docx", "oversized", 1000), undefined);
  });

  void it("builds an oversized PDF and OOXML that are still well formed, close to the size asked", () => {
    const size = 3 * 1024 * 1024;
    const pdf = hostileVariant("pdf", "oversized", size * 5);
    assert.ok(pdf);
    assert.ok(Math.abs(pdf.bytes.length - size) < 64, `size ${String(pdf.bytes.length)}`);
    assert.equal(checkPdf(pdf.bytes).valid, true);
    const docx = hostileVariant("docx", "oversized", size * 5);
    assert.ok(docx);
    assert.ok(docx.bytes.length >= size - 4096);
    assert.equal(checkZip(docx.bytes, 128 * 1024 * 1024).valid, true);
    assert.equal(docxHasText(docx.bytes, "ARTEFACT LANE ONE"), true);
  });

  void it("builds a docx bomb that inflates to the size asked and deflates far smaller", () => {
    const inflated = 8 * 1024 * 1024;
    const bomb = buildDocxBomb(inflated);
    assert.ok(bomb.length < inflated / 50);
    const xml = readZipEntry(bomb, "word/document.xml");
    assert.ok(xml);
    assert.ok(xml.length <= inflated && xml.length > inflated - 4096);
    assert.equal(checkZip(bomb, 16 * 1024 * 1024).valid, true);
    assert.throws(() => buildDocxBomb(257 * 1024 * 1024));
    assert.throws(() => buildDocxBomb(10));
  });

  void it("bounds the page count", () => {
    assert.throws(() => buildManyPagesPdf(0));
    assert.throws(() => buildManyPagesPdf(1_000_000));
  });
});
