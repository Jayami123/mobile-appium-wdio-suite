/**
 * Lane 4 serialized-item oracle. Parses Joplin's WebDAV item files (<id>.md under the sync root) into typed items.
 *
 * Format, observed in the Lane 4 probe rounds 1-5 (artifacts p3-lane4-probe-round1-46195137450 and later rounds):
 *   <title line>
 *   <blank line>
 *   <body lines, may be empty>
 *   <blank line>
 *   key: value            (id, created_time, updated_time, ..., parent_id, ..., type_)
 *
 * type_ codes observed on this image: 1 = note (5 items), 2 = folder/notebook (1), 4 = resource metadata (3).
 * Codes 5 (tag) and 6 (note-tag) are Joplin's codes from the fork source only; no tag item was observed (probe rounds
 * saw tags: 0), so those kinds are marked unconfirmed in CONFIRMED_KINDS and must not be asserted on until observed.
 *
 * A file that has no metadata block, or whose id does not match its file name, is rejected as truncated or malformed.
 * Pure functions only; the WebDAV fetching lives in the spec.
 */

export type JopItemKind = "note" | "notebook" | "resource" | "tag" | "note-tag";

export interface JopItem {
  readonly id: string;
  readonly kind: JopItemKind;
  readonly title: string;
  readonly body: string;
  readonly parentId: string;
  readonly updatedTime: string;
}

export class JopItemError extends Error {
  constructor(
    readonly reason: "truncated" | "malformed" | "unknown-type",
    message: string,
  ) {
    super(message);
    this.name = "JopItemError";
  }
}

const TYPE_CODES: Readonly<Record<string, JopItemKind>> = {
  "1": "note",
  "2": "notebook",
  "4": "resource",
  "5": "tag",
  "6": "note-tag",
};

/** Kinds whose code was observed on this image. tag and note-tag are candidates only. */
export const CONFIRMED_KINDS: ReadonlySet<JopItemKind> = new Set<JopItemKind>(["note", "notebook", "resource"]);

const FILE_NAME = /^([0-9a-f]{32})\.md$/;
const KEY_LINE = /^([a-z_]+): ?(.*)$/;

/** Parses one item file. Throws JopItemError for a truncated, malformed or unknown-type item. */
export function parseJopItem(fileName: string, text: string): JopItem {
  const match = FILE_NAME.exec(fileName);
  if (match === null) throw new JopItemError("malformed", "file name is not <32 hex>.md");
  const fileId = match[1] ?? "";

  const lines = text.replace(/\r\n/g, "\n").split("\n");
  // The metadata block is the trailing run of key lines. Scan back from the last type_ line.
  const typeIndex = lines.map((l) => /^type_: ?/.test(l)).lastIndexOf(true);
  if (typeIndex < 0) throw new JopItemError("truncated", "no type_ line: metadata block is missing");
  let start = typeIndex;
  while (start > 0 && KEY_LINE.test(lines[start - 1] ?? "")) start -= 1;
  if (start < 2 || (lines[start - 1] ?? "") !== "") {
    throw new JopItemError("truncated", "metadata block is not preceded by a blank line");
  }
  const meta = new Map<string, string>();
  for (const line of lines.slice(start, typeIndex + 1)) {
    const kv = KEY_LINE.exec(line);
    if (kv !== null) meta.set(kv[1] ?? "", (kv[2] ?? "").trim());
  }
  if (meta.get("id") !== fileId) throw new JopItemError("malformed", "id in metadata does not match the file name");
  const typeCode = meta.get("type_") ?? "";
  const kind = TYPE_CODES[typeCode];
  if (kind === undefined) throw new JopItemError("unknown-type", `unknown type_ code ${typeCode}`);
  const updatedTime = meta.get("updated_time") ?? "";
  if (updatedTime === "") throw new JopItemError("truncated", "updated_time is missing");

  const title = lines[0] ?? "";
  if (title.trim() === "") throw new JopItemError("malformed", "title line is empty");
  // Body is everything between the title's blank line and the blank line before the metadata block.
  const body = lines.slice(2, start - 1).join("\n");
  return { id: fileId, kind, title, body, parentId: meta.get("parent_id") ?? "", updatedTime };
}

/** Extracts the <d:href> file names from a PROPFIND depth-1 multistatus body, decoded, without the directory entry. */
export function propfindNames(multistatusXml: string): string[] {
  const names: string[] = [];
  for (const m of multistatusXml.matchAll(/<d:href>([^<]+)<\/d:href>/g)) {
    const raw = m[1] ?? "";
    if (raw.endsWith("/")) continue; // the collection itself and sub-collections are not items
    const href = decodeURIComponent(raw);
    const name = href
      .split("/")
      .filter((s) => s !== "")
      .pop();
    if (name !== undefined && name !== "") names.push(name);
  }
  return names;
}

/** Keeps only the items whose body or title contains the marker. Used for every "zero duplicate" and "tree" assertion. */
export function itemsWithMarker(items: readonly JopItem[], marker: string): JopItem[] {
  return items.filter((i) => i.title.includes(marker) || i.body.includes(marker));
}

/** Count of distinct item ids carrying the marker. A duplicate note appears as a count above 1. */
export function distinctIdsWithMarker(items: readonly JopItem[], marker: string): number {
  return new Set(itemsWithMarker(items, marker).map((i) => i.id)).size;
}
