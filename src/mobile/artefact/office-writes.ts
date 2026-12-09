/**
 * What an opened Office or zip document may leave on the device (lane 4, P3-AF-XXE-001 and P3-AF-ZIP-001).
 *
 * The allowed set is the app's own bookkeeping, as the CONTROL (a plain .docx) writes it:
 *  - the working copy of the document: files/Documents/<24 hex>/<the document's own name> (the copy is named after the
 *    file, under a hash of its URI: engine/DocumentFiles.kt `workingCopy`);
 *  - the thumbnail of the document: cache/thumbs/<40 hex>.png;
 *  - the recent-files list: files/recent.json.
 * Anything else that is created is a write. A write whose path ends in a name taken from the zip (an entry name, with
 * its leading slashes and `../` removed) is an extraction, and is reported separately.
 */

export const APP_ROOT = (pkg: string): string => `/data/data/${pkg}`;

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether a created path is one of the app's own bookkeeping writes for this document. */
export function isAllowedWrite(path: string, pkg: string, docName: string): boolean {
  const root = escapeRe(APP_ROOT(pkg));
  const patterns: readonly RegExp[] = [
    new RegExp(`^${root}/files/Documents/[0-9a-f]{24}/${escapeRe(docName)}$`),
    new RegExp(`^${root}/cache/thumbs/[0-9a-f]{40}\\.png$`),
    new RegExp(`^${root}/files/recent\\.json$`),
  ];
  return patterns.some((p) => p.test(path));
}

/** Created paths that are not allowed writes. */
export function unexpectedWrites(created: readonly string[], pkg: string, docName: string): string[] {
  return created.filter((p) => !isAllowedWrite(p, pkg, docName));
}

/** The name of a zip entry as a file path would end: no leading slashes and no `../` segments. */
export function entryTail(entry: string): string {
  return entry.replace(/^(\.\.\/|\/)+/, "").replace(/^\/+/, "");
}

/** Created paths whose tail is the tail of a zip entry name: an extraction by name, the thing the oracle forbids. */
export function extractedByName(created: readonly string[], entries: readonly string[]): string[] {
  const tails = entries.map(entryTail).filter((t) => t !== "");
  return created.filter((p) => tails.some((t) => p === t || p.endsWith(`/${t}`)));
}
