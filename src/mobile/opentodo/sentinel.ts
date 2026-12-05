import type { OtTokenClient } from "./rest.js";
import { taskRefs } from "./rest.js";

/**
 * Run-unique sentinels and cleanup for the OpenTodo cases. Every case names its data `p3ot-<run>-<case>-<n>`. A case
 * removes what it made in `after`; the final sweep deletes leftovers with the run prefix; the leak check fails the job on
 * QA-owned leftovers only. Guard classifiers fail safe: unsure means keep the row and report it.
 */
export const SENTINEL_ROOT = "p3ot";

/** `p3ot-<run>-<case>`: lower-case letters, digits and dashes (the data-scan sentinel alphabet). */
export function runPrefix(runId: string, caseId: string): string {
  const run = runId.toLowerCase().replace(/[^a-z0-9]/g, "");
  const kase = caseId
    .toLowerCase()
    .replace(/^p3-ot-/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (run === "" || kase === "") throw new Error("sentinel: run id or case id is empty after cleaning");
  return `${SENTINEL_ROOT}-${run}-${kase}`;
}

/** A sentinel title or name for item n of a case. */
export function sentinel(prefix: string, n: number | string): string {
  return `${prefix}-${String(n)}`;
}

/**
 * True only for a title that starts with `p3ot-<run>-` for the given run (or any run when `run` is undefined) followed by a
 * case and a counter. Anything else is not QA-owned, so it is never swept.
 */
export function isQaOwned(title: string, run?: string): boolean {
  const m = /^p3ot-([a-z0-9]+)-[a-z0-9-]+$/.exec(title);
  if (m === null) return false;
  return run === undefined || m[1] === run.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export class CleanupError extends Error {
  constructor(caseId: string, what: string) {
    super(`CLEANUP FAILED: ${caseId}, ${what}`);
    this.name = "CleanupError";
  }
}

type Undo = { readonly what: string; readonly run: () => Promise<void> };

/** Collects undo actions for one case. `run` executes them last-in-first-out and throws a labelled error if any failed. */
export class CaseCleanup {
  private readonly undos: Undo[] = [];

  constructor(readonly caseId: string) {}

  add(what: string, run: () => Promise<void>): void {
    this.undos.push({ what, run });
  }

  async run(): Promise<void> {
    const failed: string[] = [];
    for (const undo of [...this.undos].reverse()) {
      try {
        await undo.run();
      } catch {
        failed.push(undo.what);
      }
    }
    this.undos.length = 0;
    if (failed.length > 0) throw new CleanupError(this.caseId, failed.join("; "));
  }
}

/** Soft-delete then purge: purge only works on an item in the Trash. A 404 on delete counts as already gone. */
export async function removeTask(client: OtTokenClient, id: string): Promise<void> {
  const del = await client.deleteTask(id);
  if (del.status !== 204 && del.status !== 404) throw new Error(`delete task: status ${String(del.status)}`);
  const purge = await client.purgeTask(id);
  if (![200, 204, 404, 409].includes(purge.status)) throw new Error(`purge task: status ${String(purge.status)}`);
}

/**
 * Deletes every task of the client's account whose title is QA-owned for the run. Returns how many it removed. Throws
 * `CLEANUP FAILED` when one cannot be removed.
 */
export async function sweepTasks(client: OtTokenClient, run: string, caseId = "sweep"): Promise<number> {
  const list = await client.listTasks();
  if (list.status !== 200) throw new CleanupError(caseId, `list tasks: status ${String(list.status)}`);
  let removed = 0;
  for (const task of taskRefs(list.body)) {
    if (!isQaOwned(task.title, run)) continue;
    try {
      await removeTask(client, task.id);
      removed += 1;
    } catch {
      throw new CleanupError(caseId, "a QA-owned task could not be removed");
    }
  }
  return removed;
}

/** Titles of QA-owned tasks still in the account, for the leak check. A list that cannot be read is a failure, not "none". */
export async function leakedTasks(client: OtTokenClient, run: string): Promise<string[]> {
  const list = await client.listTasks();
  if (list.status !== 200) throw new CleanupError("leak check", `list tasks: status ${String(list.status)}`);
  return taskRefs(list.body)
    .map((t) => t.title)
    .filter((t) => isQaOwned(t, run));
}

/** Removes every task of the client's account whose title equals the sentinel title exactly. Returns how many. */
export async function removeTasksTitled(client: OtTokenClient, title: string): Promise<number> {
  if (!isQaOwned(title)) throw new Error("removeTasksTitled: refusing a title that is not QA-owned");
  const list = await client.listTasks();
  if (list.status !== 200) throw new Error(`list tasks: status ${String(list.status)}`);
  let removed = 0;
  for (const task of taskRefs(list.body)) {
    if (task.title !== title) continue;
    await removeTask(client, task.id);
    removed += 1;
  }
  return removed;
}

/** Soft-deletes then purges a project the case made. 404 counts as already gone. */
export async function removeProject(client: OtTokenClient, id: string): Promise<void> {
  const del = await client.deleteProject(id);
  if (del.status !== 204 && del.status !== 404) throw new Error(`delete project: status ${String(del.status)}`);
  const purge = await client.purgeProject(id);
  if (![200, 204, 404, 409].includes(purge.status)) throw new Error(`purge project: status ${String(purge.status)}`);
}
