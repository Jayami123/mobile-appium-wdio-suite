/**
 * Lane 4 serialized-item oracle. Parses Joplin's WebDAV item files (<id>.md under the sync root) into typed items.
 *
 * Note and notebook format, observed in the Lane 4 probe rounds 1-9:
 *   <title line>
 *   <blank line>
 *   <body lines, may be empty>
 *   <blank line>
 *   key: value            (id, created_time, updated_time, ..., parent_id, ..., type_)
 *
 * Revision format (type_ 13), observed in probe rounds 8 and 9: no title and no body. The file starts with `id:` and
 * carries `item_id` (the note it belongs to), `item_updated_time`, `title_diff`, `body_diff`, `metadata_diff` and
 * `type_: 13`. The diff fields contain the note's text, so a marker search over raw text matches revisions too. Counts of
 * notes therefore use notesWithMarker(), which reads note items only.
 *
 * type_ codes observed on this image: 1 = note, 2 = notebook, 4 = resource metadata, 13 = revision.
 * Codes 5 (tag) and 6 (note-tag) come from Joplin's source only; no tag item was observed (probe rounds saw tags: 0),
 * so those kinds are not in CONFIRMED_KINDS and must not be asserted on until observed.
 *
 * A file with no metadata block, or whose id does not match its file name, is rejected as truncated or malformed.
 * Pure functions only; the WebDAV fetching lives in the spec.
 */

export type JopItemKind = "note" | "notebook" | "resource" | "tag" | "note-tag" | "revision";

export interface JopItem {
  readonly id: string;
  readonly kind: JopItemKind;
  readonly title: string;
  readonly body: string;
  readonly parentId: string;
  readonly updatedTime: string;
  /** For revisions: the id of the note the revision belongs to. Empty for every other kind. */
  readonly ofItemId: string;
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
  "13": "revision",
};

/** Kinds whose code was observed on this image. tag and note-tag are candidates only. */
export const CONFIRMED_KINDS: ReadonlySet<JopItemKind> = new Set<JopItemKind>([
  "note",
  "notebook",
  "resource",
  "revision",
]);

const FILE_NAME = /^([0-9a-f]{32})\.md$/;
const KEY_LINE = /^([a-z_]+): ?(.*)$/;
const TYPE_LINE = /^type_: ?(\d+)\s*$/;

/** Parses one item file. Throws JopItemError for a truncated, malformed or unknown-type item. */
export function parseJopItem(fileName: string, text: string): JopItem {
  const match = FILE_NAME.exec(fileName);
  if (match === null) throw new JopItemError("malformed", "file name is not <32 hex>.md");
  const fileId = match[1] ?? "";

  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const typeIndex = lines.map((l) => TYPE_LINE.test(l)).lastIndexOf(true);
  if (typeIndex < 0) throw new JopItemError("truncated", "no type_ line: metadata block is missing");
  const typeCode = TYPE_LINE.exec(lines[typeIndex] ?? "")?.[1] ?? "";
  if (typeCode === "13") return parseRevision(fileId, lines);

  // The metadata block is the trailing run of key lines. Scan back from the type_ line.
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
  const kind = TYPE_CODES[typeCode];
  if (kind === undefined) throw new JopItemError("unknown-type", `unknown type_ code ${typeCode}`);
  const updatedTime = meta.get("updated_time") ?? "";
  if (updatedTime === "") throw new JopItemError("truncated", "updated_time is missing");

  const title = lines[0] ?? "";
  if (title.trim() === "") throw new JopItemError("malformed", "title line is empty");
  // Body is everything between the title's blank line and the blank line before the metadata block.
  const body = lines.slice(2, start - 1).join("\n");
  return { id: fileId, kind, title, body, parentId: meta.get("parent_id") ?? "", updatedTime, ofItemId: "" };
}

/** Revision item: key lines only. Requires id, item_id and updated_time; any missing one means a truncated file. */
function parseRevision(fileId: string, lines: readonly string[]): JopItem {
  const meta = new Map<string, string>();
  for (const line of lines) {
    const kv = KEY_LINE.exec(line);
    if (kv !== null && !meta.has(kv[1] ?? "")) meta.set(kv[1] ?? "", (kv[2] ?? "").trim());
  }
  if (meta.get("id") !== fileId) throw new JopItemError("malformed", "revision id does not match the file name");
  const ofItemId = meta.get("item_id") ?? "";
  if (!/^[0-9a-f]{32}$/.test(ofItemId)) throw new JopItemError("truncated", "revision has no item_id");
  const updatedTime = meta.get("updated_time") ?? "";
  if (updatedTime === "") throw new JopItemError("truncated", "revision updated_time is missing");
  return { id: fileId, kind: "revision", title: "", body: "", parentId: "", updatedTime, ofItemId };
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

/** Note items only (type_ 1). Revisions, notebooks and resources are excluded. */
export function notesOnly(items: readonly JopItem[]): JopItem[] {
  return items.filter((i) => i.kind === "note");
}

/** Keeps only the note items whose title or body contains the marker. Every duplicate and marker count uses this. */
export function notesWithMarker(items: readonly JopItem[], marker: string): JopItem[] {
  return notesOnly(items).filter((i) => i.title.includes(marker) || i.body.includes(marker));
}

/** Count of distinct note ids carrying the marker. A duplicate note appears as a count above 1. Revisions never count. */
export function distinctIdsWithMarker(items: readonly JopItem[], marker: string): number {
  return new Set(notesWithMarker(items, marker).map((i) => i.id)).size;
}
