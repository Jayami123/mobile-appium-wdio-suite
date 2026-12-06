import { readZipEntry, writeZip } from "./artefact-zip.js";

/**
 * Minimal OOXML files written from the ECMA-376 part layout, byte for byte reproducible. [UNVERIFIED] that Artefact's
 * engine opens them: every format gets a positive control in discovery before its hostile variants are trusted
 * (docs/plans/2026-12-06-p3-af-lane1.md, D3).
 */
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS_REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const NS_DOC_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS_CT = "http://schemas.openxmlformats.org/package/2006/content-types";
const WORD_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const CT = "application/vnd.openxmlformats-officedocument";

/** Text that is safe inside an XML element and a PDF literal: letters, digits, spaces, a few marks. */
const PLAIN = /^[A-Za-z0-9 .,_-]+$/;
const plain = (text: string): string => {
  if (!PLAIN.test(text)) throw new Error("ooxml: text outside the plain set");
  return text;
};

const buf = (xml: string): Buffer => Buffer.from(XML + xml, "utf8");

const rels = (id: string, type: string, target: string): string =>
  `<Relationships xmlns="${NS_REL}"><Relationship Id="${id}" Type="${NS_DOC_REL}/${type}" Target="${target}"/></Relationships>`;

const contentTypes = (overrides: readonly (readonly [string, string])[]): string =>
  `<Types xmlns="${NS_CT}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
  `<Default Extension="xml" ContentType="application/xml"/>` +
  overrides.map(([part, type]) => `<Override PartName="${part}" ContentType="${type}"/>`).join("") +
  `</Types>`;

export const DOCX_MIME = `${CT}.wordprocessingml.document`;
export const XLSX_MIME = `${CT}.spreadsheetml.sheet`;
export const PPTX_MIME = `${CT}.presentationml.presentation`;

export function docxDocumentXml(paragraphs: readonly string[]): string {
  const body = paragraphs.map((p) => `<w:p><w:r><w:t xml:space="preserve">${plain(p)}</w:t></w:r></w:p>`).join("");
  return `${XML}<w:document xmlns:w="${WORD_NS}"><w:body>${body}<w:sectPr/></w:body></w:document>`;
}

export function buildDocx(paragraphs: readonly string[] = ["ARTEFACT LANE ONE"]): Buffer {
  return writeZip([
    {
      name: "[Content_Types].xml",
      data: buf(contentTypes([["/word/document.xml", `${CT}.wordprocessingml.document.main+xml`]])),
    },
    { name: "_rels/.rels", data: buf(rels("rId1", "officeDocument", "word/document.xml")) },
    { name: "word/document.xml", data: Buffer.from(docxDocumentXml(paragraphs), "utf8") },
  ]);
}

export function buildXlsx(cell = "ARTEFACT LANE ONE"): Buffer {
  const sheet =
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>` +
    `<row r="1"><c r="A1" t="inlineStr"><is><t>${plain(cell)}</t></is></c></row></sheetData></worksheet>`;
  const workbook =
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${NS_DOC_REL}">` +
    `<sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  return writeZip([
    {
      name: "[Content_Types].xml",
      data: buf(
        contentTypes([
          ["/xl/workbook.xml", `${CT}.spreadsheetml.sheet.main+xml`],
          ["/xl/worksheets/sheet1.xml", `${CT}.spreadsheetml.worksheet+xml`],
        ]),
      ),
    },
    { name: "_rels/.rels", data: buf(rels("rId1", "officeDocument", "xl/workbook.xml")) },
    { name: "xl/workbook.xml", data: buf(workbook) },
    { name: "xl/_rels/workbook.xml.rels", data: buf(rels("rId1", "worksheet", "worksheets/sheet1.xml")) },
    { name: "xl/worksheets/sheet1.xml", data: buf(sheet) },
  ]);
}

export function buildPptx(text = "ARTEFACT LANE ONE"): Buffer {
  const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
  const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
  const tree = (shapes: string): string =>
    `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree></p:cSld>`;
  const slide = `<p:sld xmlns:p="${P}" xmlns:a="${A}">${tree(
    `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/>` +
      `<p:txBody><a:bodyPr/><a:p><a:r><a:t>${plain(text)}</a:t></a:r></a:p></p:txBody></p:sp>`,
  )}</p:sld>`;
  const master =
    `<p:sldMaster xmlns:p="${P}" xmlns:a="${A}" xmlns:r="${NS_DOC_REL}">${tree("")}` +
    `<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
    `<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`;
  const layout = `<p:sldLayout xmlns:p="${P}" xmlns:a="${A}" type="blank">${tree("")}</p:sldLayout>`;
  const presentation =
    `<p:presentation xmlns:p="${P}" xmlns:r="${NS_DOC_REL}"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>` +
    `<p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`;
  const presRels =
    `<Relationships xmlns="${NS_REL}"><Relationship Id="rId1" Type="${NS_DOC_REL}/slideMaster" Target="slideMasters/slideMaster1.xml"/>` +
    `<Relationship Id="rId2" Type="${NS_DOC_REL}/slide" Target="slides/slide1.xml"/></Relationships>`;
  return writeZip([
    {
      name: "[Content_Types].xml",
      data: buf(
        contentTypes([
          ["/ppt/presentation.xml", `${CT}.presentationml.presentation.main+xml`],
          ["/ppt/slides/slide1.xml", `${CT}.presentationml.slide+xml`],
          ["/ppt/slideMasters/slideMaster1.xml", `${CT}.presentationml.slideMaster+xml`],
          ["/ppt/slideLayouts/slideLayout1.xml", `${CT}.presentationml.slideLayout+xml`],
        ]),
      ),
    },
    { name: "_rels/.rels", data: buf(rels("rId1", "officeDocument", "ppt/presentation.xml")) },
    { name: "ppt/presentation.xml", data: buf(presentation) },
    { name: "ppt/_rels/presentation.xml.rels", data: buf(presRels) },
    { name: "ppt/slides/slide1.xml", data: buf(slide) },
    {
      name: "ppt/slides/_rels/slide1.xml.rels",
      data: buf(rels("rId1", "slideLayout", "../slideLayouts/slideLayout1.xml")),
    },
    { name: "ppt/slideMasters/slideMaster1.xml", data: buf(master) },
    {
      name: "ppt/slideMasters/_rels/slideMaster1.xml.rels",
      data: buf(rels("rId1", "slideLayout", "../slideLayouts/slideLayout1.xml")),
    },
    { name: "ppt/slideLayouts/slideLayout1.xml", data: buf(layout) },
    {
      name: "ppt/slideLayouts/_rels/slideLayout1.xml.rels",
      data: buf(rels("rId1", "slideMaster", "../slideMasters/slideMaster1.xml")),
    },
  ]);
}

/**
 * True when the DOCX's word/document.xml, with its tags stripped, contains `text`. Guard classifier: false on any doubt
 * (not a zip, no such part, a bad CRC). Text split across runs still matches because tags are stripped first.
 */
export function docxHasText(docx: Buffer, text: string): boolean {
  const xml = readZipEntry(docx, "word/document.xml");
  if (xml === undefined) return false;
  const stripped = xml
    .toString("utf8")
    .replace(/<\/w:p>/g, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
  return stripped.includes(text);
}
