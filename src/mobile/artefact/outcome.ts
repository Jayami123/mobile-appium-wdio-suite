import { nodeName, parseNodes } from "./nodes.js";
import { viewerMarkerShown } from "./viewer.js";
import type { Format, HostileKind } from "../../fixtures/artefact-hostile.js";

/**
 * What the app shows after a file is handed to it (P3-AF-FILE-001). Read from one page source. The viewer is the title
 * directly above a page count or a sheet name (`viewerMarkerShown`); a refusal is one of the error texts below, which the
 * app shows in a transient window of its own (a toast: dump window-id 29 in run 47577404859, `run/017-d1-16-*`).
 */
export type Outcome =
  | { readonly kind: "viewer"; readonly marker: string }
  | { readonly kind: "error"; readonly text: string }
  | { readonly kind: "none" };

/** Secondary markers, with the evidence run: PDF, DOCX and PPTX show `Page 1 of 1`; XLSX shows its sheet `Sheet1`. */
export const VIEWER_SECONDARY: readonly string[] = ["Page 1 of 1", "Sheet1"];

/** Error texts seen in run 47577404859 (artifact p3-af-l1-af-l1-d1 and d2, `run/*-3s.xml`), matched as substrings. */
export const ERROR_TEXTS = {
  pdfUnreadable: "the file is not a readable PDF: no readable page tree or cross-reference data was found",
  xlsxZip: "the file is not a valid zip package: invalid Zip archive: Could not find EOCD",
  pptxZip: "not a PPTX file: invalid Zip archive: Could not find EOCD",
} as const;

/** `Page 1 of <n>`: the page count of any document (5,000 pages in run 47578704451; 7,804 for the 16 MiB bomb, same run). */
const PAGE_COUNT = /^Page 1 of \d+$/;

export function classifyOutcome(xml: string, title: string, extraViewerMarkers: readonly string[] = []): Outcome {
  const nodes = parseNodes(xml);
  const pageCounts = nodes.map((n) => n.text).filter((t) => PAGE_COUNT.test(t));
  for (const marker of [...new Set([...VIEWER_SECONDARY, ...pageCounts, ...extraViewerMarkers])]) {
    if (viewerMarkerShown(xml, title, marker)) return { kind: "viewer", marker };
  }
  const known = Object.values(ERROR_TEXTS);
  for (const node of nodes) {
    const name = nodeName(node);
    if (known.some((text) => name.includes(text))) return { kind: "error", text: name };
  }
  return { kind: "none" };
}

export type Expected = { readonly kind: "viewer" } | { readonly kind: "error"; readonly contains: string };

/**
 * The outcome per format and variant, pinned from run 47577404859 (first observation, then pinned). Notable: the app
 * decides by content, not by the extension (a DOCX named .pdf opens in the document viewer, a PDF named .docx in the PDF
 * viewer); a PDF cut at 50 % is repaired and opens; a zero-byte file of any format says "not a readable PDF".
 */
export const EXPECTED: Readonly<Record<Format, Readonly<Record<"valid" | HostileKind, Expected>>>> = {
  pdf: {
    valid: { kind: "viewer" },
    truncated: { kind: "viewer" },
    "zero-byte": { kind: "error", contains: ERROR_TEXTS.pdfUnreadable },
    "wrong-type": { kind: "viewer" },
    oversized: { kind: "viewer" },
  },
  docx: {
    valid: { kind: "viewer" },
    truncated: { kind: "error", contains: ERROR_TEXTS.pdfUnreadable },
    "zero-byte": { kind: "error", contains: ERROR_TEXTS.pdfUnreadable },
    "wrong-type": { kind: "viewer" },
    oversized: { kind: "viewer" },
  },
  xlsx: {
    valid: { kind: "viewer" },
    truncated: { kind: "error", contains: ERROR_TEXTS.xlsxZip },
    "zero-byte": { kind: "error", contains: ERROR_TEXTS.pdfUnreadable },
    "wrong-type": { kind: "viewer" },
    oversized: { kind: "viewer" },
  },
  pptx: {
    valid: { kind: "viewer" },
    truncated: { kind: "error", contains: ERROR_TEXTS.pptxZip },
    "zero-byte": { kind: "error", contains: ERROR_TEXTS.pdfUnreadable },
    "wrong-type": { kind: "viewer" },
    oversized: { kind: "viewer" },
  },
};

export function matchesExpected(outcome: Outcome, expected: Expected): boolean {
  if (expected.kind === "viewer") return outcome.kind === "viewer";
  return outcome.kind === "error" && outcome.text.includes(expected.contains);
}

export const describeOutcome = (outcome: Outcome): string =>
  outcome.kind === "viewer"
    ? `viewer (${outcome.marker})`
    : outcome.kind === "error"
      ? `error: ${outcome.text}`
      : "no viewer and no known error text";
