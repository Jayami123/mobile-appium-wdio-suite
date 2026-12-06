import { quoted, type Sh } from "./sh.js";

/**
 * Every file a lane-1 case creates carries a run-unique prefix, `p3af-<run id>-<case>-`, so that cleanup and the leak
 * check can tell QA-owned files from everything else. `artefact-smoke-fixture.pdf` (the smoke's file) never matches.
 */
export const SENTINEL_ROOT = "p3af-";

export function currentRunId(env: NodeJS.ProcessEnv = process.env): string {
  const id = env["GITHUB_RUN_ID"] ?? "";
  return /^\d{1,20}$/.test(id) ? id : "local";
}

export function sentinelPrefix(runId: string, caseId: string): string {
  if (!/^[A-Za-z0-9]{1,20}$/.test(runId)) throw new Error("sentinel: bad run id");
  const slug = caseId.toLowerCase().replace(/^p3-af-/, "");
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) throw new Error("sentinel: bad case id");
  return `${SENTINEL_ROOT}${runId}-${slug}-`;
}

export const sentinelName = (prefix: string, suffix: string): string => {
  if (!prefix.startsWith(SENTINEL_ROOT)) throw new Error("sentinel: prefix does not start with the QA root");
  if (!/^[A-Za-z0-9._-]+$/.test(suffix)) throw new Error("sentinel: bad suffix");
  return `${prefix}${suffix}`;
};

/**
 * Guard classifier: true only for a plain file name that starts with the QA root. A path, a quote, an empty name or
 * anything else is "not ours", which means the file is kept.
 */
export function isQaOwnedName(name: string): boolean {
  const base = qaBase(name);
  // A space and round brackets are allowed: the system makes a clashing name unique as `<name> (1).pdf` (P3-AF-RACE-001).
  return base.startsWith(SENTINEL_ROOT) && base.length > SENTINEL_ROOT.length && /^[A-Za-z0-9._() -]+$/.test(base);
}

/**
 * The name without MediaStore's hidden prefix: a file still being written (or trashed) is `.pending-<time>-<name>` or
 * `.trashed-<time>-<name>` (P3-AF-KILL-001 can leave one behind). The rest of the name decides ownership.
 */
export function qaBase(name: string): string {
  return name.replace(/^\.(?:pending|trashed)-\d+-/, "");
}

export class CleanupError extends Error {
  constructor(caseId: string, what: string) {
    super(`CLEANUP FAILED: ${caseId}, ${what}`);
    this.name = "CleanupError";
  }
}

/** Names of QA-owned files in a device directory (only ours; empty when the directory is absent). */
export async function listQaOwned(sh: Sh, dir: string, prefix: string = SENTINEL_ROOT): Promise<string[]> {
  const out = await sh(`ls -1A ${quoted(dir)} 2>/dev/null; echo`);
  return out
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => isQaOwnedName(l) && qaBase(l).startsWith(prefix));
}

/**
 * Removes the QA-owned files with `prefix` from each directory, then lists again. A file that is still there throws a
 * labelled error. Never swallows a failure. `prefix` defaults to every QA file (the final sweep).
 */
export async function cleanupFiles(
  sh: Sh,
  caseId: string,
  dirs: readonly string[],
  prefix: string = SENTINEL_ROOT,
): Promise<number> {
  let removed = 0;
  for (const dir of dirs) {
    for (const name of await listQaOwned(sh, dir, prefix)) {
      await sh(`rm -f ${quoted(`${dir}/${name}`)}`);
      removed++;
    }
    const left = await listQaOwned(sh, dir, prefix);
    if (left.length > 0)
      throw new CleanupError(caseId, `${String(left.length)} file(s) left in ${dir}: ${left.join(", ")}`);
  }
  return removed;
}
