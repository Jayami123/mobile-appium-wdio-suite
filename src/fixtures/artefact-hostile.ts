import { buildDocx, buildPptx, buildXlsx, DOCX_MIME, docxDocumentXml, PPTX_MIME, XLSX_MIME } from "./artefact-ooxml.js";
import { buildPdf } from "./artefact-pdf.js";
import { parseZip, readZipEntry, writeZip } from "./artefact-zip.js";

/**
 * Hostile fixture variants for P3-AF-FILE-001 and P3-AF-FILE-002 (docs/plans/2026-12-06-p3-af-lane1.md, D3). Everything
 * is generated at run time and is byte for byte reproducible. Sizes are chosen so that the runner and the emulator are
 * never put at risk: see `oversizeBytes` and the hard caps below.
 */
export type Format = "pdf" | "docx" | "xlsx" | "pptx";
export const FORMATS: readonly Format[] = ["pdf", "docx", "xlsx", "pptx"];

export const MIME: Readonly<Record<Format, string>> = {
  pdf: "application/pdf",
  docx: DOCX_MIME,
  xlsx: XLSX_MIME,
  pptx: PPTX_MIME,
};

export function buildValid(format: Format): Buffer {
  switch (format) {
    case "pdf":
      return buildPdf();
    case "docx":
      return buildDocx();
    case "xlsx":
      return buildXlsx();
    case "pptx":
      return buildPptx();
  }
}

export type HostileKind = "truncated" | "zero-byte" | "wrong-type" | "oversized";
export const HOSTILE_KINDS: readonly HostileKind[] = ["truncated", "zero-byte", "wrong-type", "oversized"];

/** Cut at 50 %. */
export const truncate = (bytes: Buffer): Buffer => Buffer.from(bytes.subarray(0, bytes.length >> 1));

/** The content of a different format under the name of this one (a PDF named .docx, a DOCX named .pdf). */
export function wrongTypeContent(format: Format): Buffer {
  return format === "pdf" ? buildDocx() : buildPdf();
}

export const MAX_OVERSIZE_BYTES = 64 * 1024 * 1024;
export const MIN_OVERSIZE_BYTES = 1024 * 1024;

/** At most 20 % of the free space and at most 64 MiB. Undefined (no oversized variant) when under 1 MiB fits. */
export function oversizeBytes(freeBytes: number): number | undefined {
  if (!Number.isFinite(freeBytes) || freeBytes <= 0) return undefined;
  const size = Math.min(MAX_OVERSIZE_BYTES, Math.floor(freeBytes * 0.2));
  return size >= MIN_OVERSIZE_BYTES ? size : undefined;
}

/** A PDF whose single content stream is padded with a long run of harmless operators, with a correct xref. */
export function buildOversizedPdf(totalBytes: number): Buffer {
  if (totalBytes > MAX_OVERSIZE_BYTES) throw new Error("oversized: above the 64 MiB cap");
  const pad = "% pad pad pad pad pad pad pad pad pad pad pad pad pad pad pad pad pad pad pad pad pad pad pad pad\n";
  const build = (bytes: number): Buffer => buildPdfWithStream(Buffer.alloc(Math.max(0, bytes), pad));
  // Two passes: the digits of /Length and of the xref offsets move the total by a few bytes.
  let padBytes = totalBytes - build(0).length;
  padBytes -= build(padBytes).length - totalBytes;
  return build(padBytes);
}

function buildPdfWithStream(extra: Buffer): Buffer {
  const text = "BT /F1 64 Tf 40 380 Td (ARTEFACT SMOKE) Tj ET\n";
  const stream = Buffer.concat([Buffer.from(text, "latin1"), extra]);
  return assemblePdf(
    [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
      stream,
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ],
    1,
  );
}

/** Builds a PDF from object bodies (strings, or a Buffer that is a stream body). Object 4 may be a stream Buffer. */
function assemblePdf(objects: readonly (string | Buffer)[], root: number): Buffer {
  const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n", "latin1")];
  let length = chunks[0]?.length ?? 0;
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(length);
    const open = Buffer.from(`${String(index + 1)} 0 obj\n`, "latin1");
    const body =
      typeof object === "string"
        ? Buffer.from(object, "latin1")
        : Buffer.concat([
            Buffer.from(`<< /Length ${String(object.length)} >>\nstream\n`, "latin1"),
            object,
            Buffer.from("endstream", "latin1"),
          ]);
    const close = Buffer.from("\nendobj\n", "latin1");
    chunks.push(open, body, close);
    length += open.length + body.length + close.length;
  });
  const rows = offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  chunks.push(
    Buffer.from(
      `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n${rows}trailer\n<< /Size ${String(objects.length + 1)} /Root ${String(root)} 0 R >>\nstartxref\n${String(length)}\n%%EOF\n`,
      "latin1",
    ),
  );
  return Buffer.concat(chunks);
}

export const MAX_PAGES = 100_000;

/** A PDF with `pages` pages that all share one content stream and one font. Starts at 5,000 per the build prompt. */
export function buildManyPagesPdf(pages: number): Buffer {
  if (!Number.isInteger(pages) || pages < 1 || pages > MAX_PAGES) throw new Error("many pages: count out of range");
  const first = 5;
  const kids = Array.from({ length: pages }, (_, i) => `${String(first + i)} 0 R`).join(" ");
  const objects: (string | Buffer)[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${String(pages)} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    Buffer.from("BT /F1 48 Tf 40 380 Td (MANY PAGES) Tj ET\n", "latin1"),
  ];
  // Object 3 is the font and object 4 the shared stream, so the page objects start at 5.
  for (let i = 0; i < pages; i++) {
    objects.push(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 4 0 R >>",
    );
  }
  return assemblePdf(objects, 1);
}

export const MAX_INFLATED_BYTES = 256 * 1024 * 1024;

/**
 * A DOCX whose word/document.xml is a valid, repeating paragraph run that inflates to `inflatedBytes` (at most 256 MiB)
 * and deflates to a few hundred KiB. A zip-bomb-like file, not a decompression attack on the runner: the inflate here
 * happens once, in memory, below the cap.
 */
export function buildDocxBomb(inflatedBytes: number): Buffer {
  if (!Number.isInteger(inflatedBytes) || inflatedBytes < 1024 || inflatedBytes > MAX_INFLATED_BYTES) {
    throw new Error("bomb: inflated size out of range (1 KiB to 256 MiB)");
  }
  const shell = docxDocumentXml(["x"]);
  const open = shell.slice(0, shell.indexOf("<w:p>"));
  const close = shell.slice(shell.indexOf("<w:sectPr/>"));
  const paragraph = '<w:p><w:r><w:t xml:space="preserve">AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA</w:t></w:r></w:p>';
  const room = inflatedBytes - open.length - close.length;
  const count = Math.max(1, Math.floor(room / paragraph.length));
  const xml = Buffer.concat([Buffer.from(open), Buffer.from(paragraph.repeat(count)), Buffer.from(close)]);
  const base = writeZip([
    { name: "[Content_Types].xml", data: Buffer.from(contentTypesOnly()) },
    { name: "_rels/.rels", data: Buffer.from(relsOnly()) },
    { name: "word/document.xml", data: xml },
  ]);
  return base;
}

const contentTypesOnly = (): string =>
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
const relsOnly = (): string =>
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';

/** One hostile file: the file name suffix, the bytes, and what it is. */
export interface HostileFile {
  readonly kind: HostileKind;
  readonly format: Format;
  /** The name the file is given (the extension of `format`, even when the bytes are another type). */
  readonly suffix: string;
  readonly bytes: Buffer;
}

export function hostileVariant(format: Format, kind: HostileKind, freeBytes: number): HostileFile | undefined {
  const valid = buildValid(format);
  const suffix = `${kind}.${format}`;
  switch (kind) {
    case "truncated":
      return { kind, format, suffix, bytes: truncate(valid) };
    case "zero-byte":
      return { kind, format, suffix, bytes: Buffer.alloc(0) };
    case "wrong-type":
      return { kind, format, suffix, bytes: wrongTypeContent(format) };
    case "oversized": {
      const size = oversizeBytes(freeBytes);
      if (size === undefined) return undefined;
      return { kind, format, suffix, bytes: format === "pdf" ? buildOversizedPdf(size) : oversizedOoxml(format, size) };
    }
  }
}

/** The valid parts of the format, plus a stored padding entry, so the archive is well formed and large. */
function oversizedOoxml(format: Exclude<Format, "pdf">, totalBytes: number): Buffer {
  const valid = buildValid(format);
  const parts = readAllEntries(valid);
  const padding = Math.max(0, totalBytes - valid.length);
  return writeZip([...parts, { name: "padding.bin", data: Buffer.alloc(padding), method: "store" }]);
}

function readAllEntries(zip: Buffer): { name: string; data: Buffer }[] {
  const parsed = parseZip(zip);
  if (!parsed.ok) throw new Error("hostile: the valid base file is not a zip");
  return parsed.entries.map((entry) => {
    const data = readZipEntry(zip, entry.name);
    if (data === undefined) throw new Error(`hostile: cannot read ${entry.name}`);
    return { name: entry.name, data };
  });
}
