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
