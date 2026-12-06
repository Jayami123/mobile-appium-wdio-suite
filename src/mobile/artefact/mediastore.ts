import type { Sh } from "./sh.js";

/** A row of `content query --uri content://media/external/file`. */
export interface MediaRow {
  readonly id: string;
  readonly name: string;
  readonly size: number | undefined;
  readonly relativePath: string;
  /** `owner_package_name`; undefined when the column is NULL (an adb push has no owner). */
  readonly owner: string | undefined;
  readonly mime: string;
}

export const MEDIA_FILES = "content://media/external/file";
export const MEDIA_PROJECTION = "_id:_display_name:_size:relative_path:owner_package_name:mime_type";

const value = (fields: Readonly<Record<string, string>>, key: string): string | undefined => {
  const v = fields[key];
  return v === undefined || v === "NULL" ? undefined : v;
};

/**
 * Parses `content query` output: `Row: 0 _id=1, _display_name=a b.pdf, _size=9, ...`. Fields are split at a comma
 * followed by `key=`, so a name that holds a comma and a space survives unless it also looks like `, key=`.
 */
export function parseRows(output: string): MediaRow[] {
  const rows: MediaRow[] = [];
  for (const line of output.split(/\r?\n/)) {
    const m = /^Row: \d+ (.*)$/.exec(line.trim());
    if (m?.[1] === undefined) continue;
    const fields: Record<string, string> = {};
    for (const part of m[1].split(/, (?=[a-z_]+=)/)) {
      const eq = part.indexOf("=");
      if (eq > 0) fields[part.slice(0, eq)] = part.slice(eq + 1);
    }
    const id = value(fields, "_id");
    const name = value(fields, "_display_name");
    if (id === undefined || name === undefined) continue;
    const size = value(fields, "_size");
    rows.push({
      id,
      name,
      size: size === undefined ? undefined : Number(size),
      relativePath: value(fields, "relative_path") ?? "",
      owner: value(fields, "owner_package_name"),
      mime: value(fields, "mime_type") ?? "",
    });
  }
  return rows;
}

export async function queryRows(sh: Sh, where?: string): Promise<MediaRow[]> {
  const clause = where === undefined ? "" : ` --where "${where}"`;
  return parseRows(await sh(`content query --uri ${MEDIA_FILES} --projection ${MEDIA_PROJECTION}${clause}`));
}

/** Rows keyed by id. A whole-table snapshot, taken before a case and again after. */
export async function snapshot(sh: Sh): Promise<Map<string, MediaRow>> {
  return new Map((await queryRows(sh)).map((row) => [row.id, row]));
}

export interface MediaDiff {
  readonly added: readonly MediaRow[];
  readonly removed: readonly MediaRow[];
  /** Same id, different name, size or path. */
  readonly changed: readonly MediaRow[];
}

export function diffSnapshots(before: ReadonlyMap<string, MediaRow>, after: ReadonlyMap<string, MediaRow>): MediaDiff {
  const added: MediaRow[] = [];
  const changed: MediaRow[] = [];
  for (const [id, row] of after) {
    const old = before.get(id);
    if (old === undefined) added.push(row);
    else if (old.name !== row.name || old.size !== row.size || old.relativePath !== row.relativePath) changed.push(row);
  }
  const removed = [...before].filter(([id]) => !after.has(id)).map(([, row]) => row);
  return { added, removed, changed };
}

/**
 * Guard classifier: may the harness delete this row? Only a row that is NEW (the caller passes `diff.added`) and that
 * either belongs to the app package or carries the QA prefix. Anything else is kept.
 */
export function removableRow(row: MediaRow, appPackage: string, prefix: string, added: readonly MediaRow[]): boolean {
  if (!added.some((a) => a.id === row.id)) return false;
  if (!/^\d+$/.test(row.id)) return false;
  return (
    (row.owner !== undefined && row.owner === appPackage) || (prefix.startsWith("p3af-") && row.name.startsWith(prefix))
  );
}

export async function deleteRow(sh: Sh, id: string): Promise<void> {
  if (!/^\d+$/.test(id)) throw new Error("mediastore: refusing a row id that is not a number");
  await sh(`content delete --uri ${MEDIA_FILES}/${id}`);
}
