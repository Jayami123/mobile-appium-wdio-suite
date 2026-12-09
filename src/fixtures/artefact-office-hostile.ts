import { buildDocx } from "./artefact-ooxml.js";
import { writeZip } from "./artefact-zip.js";

/**
 * Hostile Word documents for the XML parser (lane 4, P3-AF-XXE-001). The parser refuses DTDs by its options
 * (engine/crates/create/src/office/xml.rs:96, `allow_dtd: false`), caps a part at 48 MiB (xml.rs:7, MAX_XML_BYTES) and
 * a nesting depth at 256 (xml.rs:26, MAX_XML_DEPTH, checked at :93). Each builder below is one of the case list's
 * variants. All bytes are made at run time. Nothing here is a product file: each docx is a zip of our own XML.
 */

export type OfficeHostileKind =
  "external-entity" | "billion-laughs" | "depth-300" | "part-49-mib" | "part-49-mib-styles" | "part-49-mib-numbering";
/** The first four are the case list's variants (word/document.xml is the oversized part for part-49-mib). */
export const OFFICE_HOSTILE_KINDS: readonly OfficeHostileKind[] = [
  "external-entity",
  "billion-laughs",
  "depth-300",
  "part-49-mib",
  "part-49-mib-styles",
  "part-49-mib-numbering",
];

export const MIB = 1024 * 1024;
/** The part size of the case list (49 MiB, just above the 48 MiB parser cap). */
export const PART_BYTES = 49 * MIB;
/** The nesting depth of the case list. The parser cap is 256. */
export const DEPTH = 300;

const CONTENT_TYPES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
  "</Types>";
const RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
  "</Relationships>";
const WORD_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

/** A docx whose word/document.xml is `documentXml` (taken as given, with its own prolog if any). */
export function docxWithDocument(documentXml: string): Buffer {
  return writeZip([
    { name: "[Content_Types].xml", data: Buffer.from(CONTENT_TYPES, "utf8") },
    { name: "_rels/.rels", data: Buffer.from(RELS, "utf8") },
    { name: "word/document.xml", data: Buffer.from(documentXml, "utf8") },
  ]);
}

/**
 * A document with an external SYSTEM entity that reads a local file, and a body that uses it. The file path is the
 * sentinel the probe plants in the app cache. A parser that reads DTDs would put the sentinel text in the output.
 */
export function externalEntityXml(sentinelPath: string): string {
  if (/["<>&\s]/.test(sentinelPath))
    throw new Error("externalEntityXml: path has characters the DTD would need escaped");
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<!DOCTYPE w [<!ENTITY xxe SYSTEM "file://${sentinelPath}">]>` +
    `<w:document xmlns:w="${WORD_NS}"><w:body><w:p><w:r><w:t>&xxe;</w:t></w:r></w:p></w:body></w:document>`
  );
}

/**
 * The classic entity expansion: ten entities of ten, each of the one before (10^9 copies of "lol" when expanded). The
 * file itself is a few hundred bytes.
 */
export function billionLaughsXml(): string {
  const decls: string[] = ['<!ENTITY lol "lol">'];
  for (let level = 1; level <= 9; level++) {
    const prev = level === 1 ? "&lol;" : `&lol${String(level - 1)};`;
    decls.push(`<!ENTITY lol${String(level)} "${prev.repeat(10)}">`);
  }
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<!DOCTYPE w [${decls.join("")}]>` +
    `<w:document xmlns:w="${WORD_NS}"><w:body><w:p><w:r><w:t>&lol9;</w:t></w:r></w:p></w:body></w:document>`
  );
}

/** Elements nested `depth` deep, with text at the bottom. Well-formed, but deeper than the parser's cap of 256. */
export function deepXml(depth: number): string {
  const open = "<n>".repeat(depth);
  const close = "</n>".repeat(depth);
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<w:document xmlns:w="${WORD_NS}"><w:body><w:p><w:r><w:t>DEPTH</w:t></w:r></w:p>${open}x${close}</w:body></w:document>`
  );
}

/**
 * A document part of `bytes` bytes: valid XML whose body is padding. It is larger than the parser's 48 MiB cap, so the
 * parser refuses it by size. The zip deflates it, so the file itself is small.
 */
export function bigPartXml(bytes: number, root = "w:document"): string {
  const head = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><${root} xmlns:w="${WORD_NS}"><w:body><w:p><w:r><w:t>BIG</w:t></w:r></w:p>`;
  const tail = `</w:body></${root}>`;
  const pad = bytes - head.length - tail.length;
  if (pad < 0) throw new Error("bigPartXml: too short");
  return `${head}${" ".repeat(pad)}${tail}`;
}

/** The document of one case-list variant. `sentinelPath` is needed by the external-entity variant only. */
export function officeHostileDocx(kind: OfficeHostileKind, sentinelPath = ""): Buffer {
  switch (kind) {
    case "external-entity":
      return docxWithDocument(externalEntityXml(sentinelPath));
    case "billion-laughs":
      return docxWithDocument(billionLaughsXml());
    case "depth-300":
      return docxWithDocument(deepXml(DEPTH));
    case "part-49-mib":
      return docxWithDocument(bigPartXml(PART_BYTES));
    case "part-49-mib-styles":
      return docxWithParts([
        { name: "word/document.xml", xml: docxDocumentXmlOf(["ARTEFACT STYLES PART"]) },
        { name: "word/styles.xml", xml: bigPartXml(PART_BYTES, "w:styles") },
      ]);
    case "part-49-mib-numbering":
      return docxWithParts([
        { name: "word/document.xml", xml: docxDocumentXmlOf(["ARTEFACT NUMBERING PART"]) },
        { name: "word/numbering.xml", xml: bigPartXml(PART_BYTES, "w:numbering") },
      ]);
  }
}

/**
 * A docx with the given parts (each a name and its XML), and the content types and root relationship of a Word document.
 * Used for the parts the converter may parse besides word/document.xml. Each part is deflated by writeZip.
 */
export function docxWithParts(parts: readonly { readonly name: string; readonly xml: string }[]): Buffer {
  return writeZip([
    { name: "[Content_Types].xml", data: Buffer.from(CONTENT_TYPES, "utf8") },
    { name: "_rels/.rels", data: Buffer.from(RELS, "utf8") },
    ...parts.map((p) => ({ name: p.name, data: Buffer.from(p.xml, "utf8") })),
  ]);
}

/** A small, valid word/document.xml with the given paragraphs (text is plain ASCII). */
export function docxDocumentXmlOf(paragraphs: readonly string[]): string {
  const body = paragraphs.map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${WORD_NS}"><w:body>${body}</w:body></w:document>`;
}

/** The control: a plain docx of the same family, which must convert. */
export function controlDocx(): Buffer {
  return buildDocx(["ARTEFACT XXE CONTROL"]);
}
