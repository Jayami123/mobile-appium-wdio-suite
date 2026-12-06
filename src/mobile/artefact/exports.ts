import type { MediaRow } from "./mediastore.js";

/**
 * P3-AF-RACE-001: the rows of a MediaStore diff that are PDF exports of the case's own file. The app names an export after
 * the document (`<title>.pdf`, "Saved as <title>.pdf in Downloads", run 47612285793 discovery e1a), and the system makes a name
 * unique by adding ` (1)`, so a second export of the same document would be `<title> (1).pdf`. Guard classifier: a row counts only
 * when it carries the case's QA prefix and ends in `.pdf`; anything else is not an export of ours.
 */
export function exportedPdfRows(added: readonly MediaRow[], prefix: string): MediaRow[] {
  if (!prefix.startsWith("p3af-")) return [];
  return added.filter((row) => row.name.startsWith(prefix) && /\.pdf$/i.test(row.name));
}

/** The text the app shows after an export: `Saved as <name> in Downloads (<size>)`. */
export const SAVED_AS = /^Saved as (.+) in Downloads \(([^)]+)\)$/;

export function savedAsName(text: string): string | undefined {
  return SAVED_AS.exec(text)?.[1];
}

/**
 * The labelled assertion of P3-AF-BUG-002 as a pure function: a double tap on `Export as PDF` must leave exactly one exported file.
 * Returns a reason when it does not (the bug is observed) and undefined when it does. The known-bug test wraps it in `expectDefect`,
 * so it passes while the bug exists and fails with `DefectGone` the day there is one file.
 */
export function exportCountFailure(rows: readonly string[], files: readonly string[]): string | undefined {
  if (rows.length === 1 && files.length === 1) return undefined;
  return `expected one exported PDF, saw ${String(rows.length)} MediaStore row(s) [${rows.join(" | ")}] and ${String(files.length)} file(s) [${files.join(" | ")}]`;
}
