/**
 * Run-unique sentinels and the cleanup guard (rule 24). Every case names its data p3bw-<run id>-<case>-<field>; cleanup removes
 * what carries the prefix and nothing else. Classifiers answer cautiously when unsure.
 */
export const SENTINEL_ROOT = "p3bw";

export function runPrefix(runId: string): string {
  if (!/^[0-9A-Za-z]+$/.test(runId)) throw new Error("sentinel: the run id must be alphanumeric");
  return `${SENTINEL_ROOT}-${runId}`;
}

export function sentinel(runId: string, caseId: string, field: string): string {
  if (!/^[a-z0-9]+$/.test(caseId) || !/^[a-z0-9]+$/.test(field))
    throw new Error("sentinel: case and field are lowercase alphanumeric");
  return `${runPrefix(runId)}-${caseId}-${field}`;
}

/** True only when the name starts with this run's prefix followed by "-". Unsure (empty, other run, other text) is false: keep the row. */
export function isQaOwned(name: string, runId: string): boolean {
  if (typeof name !== "string" || name === "") return false;
  let prefix: string;
  try {
    prefix = runPrefix(runId);
  } catch {
    return false;
  }
  return name.startsWith(`${prefix}-`);
}

/** True when the name belongs to any p3bw run (leak check, sweep of an older run): still only the exact root plus "-". */
export function isAnyQaOwned(name: string): boolean {
  return typeof name === "string" && /^p3bw-[0-9A-Za-z]+-/.test(name);
}

export interface Row {
  readonly id: string;
  readonly name: string;
}

export interface Store {
  list(): Promise<Row[]>;
  remove(id: string): Promise<void>;
}

export class CleanupError extends Error {
  constructor(caseId: string, what: string) {
    super(`CLEANUP FAILED: ${caseId}, ${what}`);
  }
}

/** Deletes this run's rows. A failed delete throws a labelled error after trying every row. */
export async function sweep(store: Store, runId: string, caseId: string): Promise<number> {
  let removed = 0;
  const failed: string[] = [];
  for (const row of await store.list()) {
    if (!isQaOwned(row.name, runId)) continue;
    try {
      await store.remove(row.id);
      removed++;
    } catch {
      failed.push(row.id);
    }
  }
  if (failed.length > 0) throw new CleanupError(caseId, `${String(failed.length)} row(s) could not be deleted`);
  return removed;
}

/** The leak check at the end of a job: fails on QA-owned leftovers only, never on other rows. */
export async function leakCheck(store: Store, caseId = "job"): Promise<void> {
  const left = (await store.list()).filter((row) => isAnyQaOwned(row.name));
  if (left.length > 0) throw new CleanupError(caseId, `${String(left.length)} QA-owned row(s) left`);
}
