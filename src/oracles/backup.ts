import { adb } from "./adb.js";

/**
 * Pure parsers for `bmgr`, the local transport dataset listing and `dumpsys backup`, so the verdict logic runs
 * without a device. Formats are the ones recorded in docs/evidence/p3-x-phase0.md (probe run 47673265017).
 * The positive control is the fixture package: a case only counts when the control shows up in the dataset.
 */

export type BmgrEnabled = "enabled" | "disabled" | "unknown";

/** Parses `bmgr enabled`: "Backup Manager currently enabled" or "... disabled". */
export function parseBmgrEnabled(text: string): BmgrEnabled {
  const match = /Backup Manager currently (enabled|disabled)/.exec(text);
  if (match?.[1] === "enabled") return "enabled";
  if (match?.[1] === "disabled") return "disabled";
  return "unknown";
}

export type BackupNowVerdict =
  | { readonly kind: "success"; readonly packageName: string }
  | { readonly kind: "failed"; readonly packageName: string; readonly result: string }
  | { readonly kind: "not-reported"; readonly packageName: string }
  | { readonly kind: "unrecognised" };

/**
 * Turns `bmgr backupnow <pkg>` output into a verdict for that package. "success" needs the package's own result line
 * to say Success; the trailing "Backup finished with result" line alone is not enough, it also covers @pm@.
 * "not-reported" means the run finished but never named the package, which is a result in its own right and not a pass.
 */
export function parseBackupNow(text: string, packageName: string): BackupNowVerdict {
  const results = new Map<string, string>();
  let finished = false;
  for (const line of text.split(/\r?\n/)) {
    const pkg = /^Package (\S+) with result: (.+?)\s*$/.exec(line);
    if (pkg?.[1] !== undefined && pkg[2] !== undefined) results.set(pkg[1], pkg[2]);
    if (/^Backup finished with result: /.test(line)) finished = true;
  }
  const own = results.get(packageName);
  if (own !== undefined) {
    return own === "Success" ? { kind: "success", packageName } : { kind: "failed", packageName, result: own };
  }
  if (finished) return { kind: "not-reported", packageName };
  return { kind: "unrecognised" };
}

export interface DatasetPresence {
  readonly full: boolean;
  readonly delta: boolean;
}

/**
 * Parses a listing of the local transport dataset (one path per line, as `find` prints it) for one package. The
 * dataset lives at /data/data/com.android.localtransport/files/1/_full/<pkg> (full backup) and .../_delta/<pkg>
 * (key/value backup). A path counts when a path segment equals the package id right after _full or _delta.
 */
export function parseDatasetListing(listing: string, packageName: string): DatasetPresence {
  let full = false;
  let delta = false;
  for (const line of listing.split(/\r?\n/)) {
    const parts = line.trim().split("/");
    for (let i = 0; i < parts.length - 1; i += 1) {
      if (parts[i + 1] !== packageName) continue;
      if (parts[i] === "_full") full = true;
      if (parts[i] === "_delta") delta = true;
    }
  }
  return { full, delta };
}

/** Parses the "Ever backed up: N" block of `dumpsys backup`: the indented package lines after the heading. */
export function parseEverBackedUp(dumpsys: string): readonly string[] {
  const lines = dumpsys.split(/\r?\n/);
  const start = lines.findIndex((line) => /^Ever backed up:/.test(line));
  if (start < 0) return [];
  const packages: string[] = [];
  for (const line of lines.slice(start + 1)) {
    const match = /^\s+(\S+)\s*$/.exec(line);
    if (match?.[1] === undefined) break;
    packages.push(match[1]);
  }
  return packages;
}

export type BackupCaseResult =
  | { readonly kind: "not-backed-up"; readonly control: "present" }
  | { readonly kind: "leaked"; readonly where: readonly string[] }
  | { readonly kind: "inconclusive"; readonly reason: "control-missing" | "backup-manager-disabled" };

export interface BackupObservation {
  readonly managerEnabled: BmgrEnabled;
  readonly control: DatasetPresence;
  readonly controlEverBackedUp: boolean;
  readonly target: DatasetPresence;
  readonly targetEverBackedUp: boolean;
}

/**
 * Classifies one backup case. Without the positive control (the fixture package present in the dataset and in the
 * "Ever backed up" list) the absence of the target proves nothing, so the case is inconclusive, never a pass.
 */
export function classifyBackupCase(observation: BackupObservation): BackupCaseResult {
  if (observation.managerEnabled !== "enabled") return { kind: "inconclusive", reason: "backup-manager-disabled" };
  const controlSeen = (observation.control.full || observation.control.delta) && observation.controlEverBackedUp;
  if (!controlSeen) return { kind: "inconclusive", reason: "control-missing" };
  const where: string[] = [];
  if (observation.target.full) where.push("_full");
  if (observation.target.delta) where.push("_delta");
  if (observation.targetEverBackedUp) where.push("ever-backed-up");
  if (where.length > 0) return { kind: "leaked", where };
  return { kind: "not-backed-up", control: "present" };
}

/** Device calls below are thin wrappers, not covered by unit tests. */

const LOCAL_TRANSPORT_FILES = "/data/data/com.android.localtransport/files/1";

export async function bmgrEnabled(): Promise<BmgrEnabled> {
  return parseBmgrEnabled((await adb(["shell", "bmgr", "enabled"])).toString("utf8"));
}

export async function bmgrEnable(on: boolean): Promise<void> {
  await adb(["shell", "bmgr", "enable", on ? "true" : "false"]);
}

export async function bmgrBackupNow(packageName: string): Promise<BackupNowVerdict> {
  const out = await adb(["shell", "bmgr", "backupnow", packageName], 120_000);
  return parseBackupNow(out.toString("utf8"), packageName);
}

/** Lists the local transport dataset. Needs a rooted adbd (`adb root`), as the probe job used. */
export async function listDataset(): Promise<string> {
  const out = await adb(["shell", `find ${LOCAL_TRANSPORT_FILES} -maxdepth 3`]);
  return out.toString("utf8");
}

export async function dumpsysBackup(): Promise<string> {
  return (await adb(["shell", "dumpsys", "backup"])).toString("utf8");
}
