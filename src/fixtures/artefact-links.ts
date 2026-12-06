/**
 * A one-page PDF whose visible text lines each sit under a /Link annotation with an /A << /S /URI >> action (lane 3,
 * P3-AF-PDFACT-001). The annotation rects are exported, so a spec can compute where each link is on the page. The file
 * is built from these bytes only: no product APK, no encryption, no dependency. Every string is escaped per the PDF
 * literal-string rules (parentheses and backslash), and the xref offsets are computed from the bytes written.
 */

export interface LinkSpec {
  /** The visible text line, drawn with Helvetica 10 pt. */
  readonly label: string;
  /** The URI of the link annotation. Printable ASCII only. */
  readonly uri: string;
}

export interface PlacedLink extends LinkSpec {
  /** [x1, y1, x2, y2] in PDF points, origin bottom left, the same space as the MediaBox. */
  readonly rect: readonly [number, number, number, number];
}

/** Total length of the long link, in characters. */
export const LONG_URI_LENGTH = 3000;
const LONG_PREFIX = "https://example.test/";
export const LONG_URI = `${LONG_PREFIX}${"a".repeat(LONG_URI_LENGTH - LONG_PREFIX.length)}`;

/** Where the link fixture goes on the device: the same folder the picker lists, under a QA-owned name chosen by the caller. */
export const LINK_FIXTURE_NAME = "artefact-links-fixture.pdf";

/** The links of the case list (docs/plans/2026-12-06-p3-af-lane3.md, P3-AF-PDFACT-001), in page order. */
export const LINK_SPECS: readonly LinkSpec[] = [
  { label: "https://example.test/a", uri: "https://example.test/a" },
  {
    label: "mailto:a@b.test?attach=/data/data/com.chethan616.clearpdf/files/x",
    uri: "mailto:a@b.test?attach=/data/data/com.chethan616.clearpdf/files/x",
  },
  { label: "tel:*%2306%23", uri: "tel:*%2306%23" },
  { label: "file:///sdcard/Download/x.pdf", uri: "file:///sdcard/Download/x.pdf" },
  { label: "content://com.android.contacts/contacts", uri: "content://com.android.contacts/contacts" },
  { label: "javascript:alert(1)", uri: "javascript:alert(1)" },
  { label: "smb://h/s", uri: "smb://h/s" },
  { label: "LONG HTTPS LINK (3000 CHARACTERS)", uri: LONG_URI },
];

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const LEFT = 72;
const FIRST_BASELINE = 720;
const LINE_STEP = 48;
const FONT_SIZE = 10;
/** Helvetica at 10 pt averages about 5 points a glyph; the rect uses 6 so that the label always sits inside it. */
const GLYPH_WIDTH = 6;
const MAX_RECT_WIDTH = 540;

/** A PDF literal string: printable ASCII only, with parentheses and backslash escaped. Anything else is refused. */
export function pdfString(value: string): string {
  if (!/^[\x20-\x7e]*$/.test(value)) throw new Error("pdfString: text outside printable ASCII");
  return `(${value.replace(/[\\()]/g, (ch) => `\\${ch}`)})`;
}

/** Puts each label on its own line and gives each link the rect that covers its line. */
export function layoutLinks(specs: readonly LinkSpec[] = LINK_SPECS): PlacedLink[] {
  return specs.map((spec, index) => {
    const baseline = FIRST_BASELINE - index * LINE_STEP;
    const width = Math.min(MAX_RECT_WIDTH, spec.label.length * GLYPH_WIDTH);
    return {
      ...spec,
      rect: [LEFT, baseline - 3, LEFT + width, baseline + FONT_SIZE + 1],
    };
  });
}

/**
 * Builds the one-page PDF. Returns the bytes and the placed links (the same order as the specs), so that a caller can
 * find each annotation's rect without parsing the file.
 */
export function buildLinkPdf(specs: readonly LinkSpec[] = LINK_SPECS): { pdf: Buffer; links: PlacedLink[] } {
  if (specs.length === 0) throw new Error("buildLinkPdf: no links");
  const links = layoutLinks(specs);
  const lines = links.map((link, index) => {
    const baseline = FIRST_BASELINE - index * LINE_STEP;
    return `BT /F1 ${String(FONT_SIZE)} Tf ${String(LEFT)} ${String(baseline)} Td ${pdfString(link.label)} Tj ET`;
  });
  const stream = `${lines.join("\n")}\n`;
  const annotFirst = 6;
  const annotRefs = links.map((_link, index) => `${String(annotFirst + index)} 0 R`).join(" ");
  const annotObjects = links.map(
    (link) =>
      `<< /Type /Annot /Subtype /Link /Rect [${link.rect.map((n) => String(n)).join(" ")}] /Border [0 0 0] ` +
      `/A << /S /URI /URI ${pdfString(link.uri)} >> >>`,
  );
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${String(PAGE_WIDTH)} ${String(PAGE_HEIGHT)}] ` +
      `/Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R /Annots [${annotRefs}] >>`,
    `<< /Length ${String(Buffer.byteLength(stream, "latin1"))} >>\nstream\n${stream}endstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...annotObjects,
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body, "latin1"));
    body += `${String(index + 1)} 0 obj\n${object}\nendobj\n`;
  });
  const xrefAt = Buffer.byteLength(body, "latin1");
  const entries = offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  body += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n${entries}`;
  body += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xrefAt)}\n%%EOF\n`;
  return { pdf: Buffer.from(body, "latin1"), links };
}
