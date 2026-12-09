import { shell } from "../../oracles/adb.js";

/**
 * Root scan of an app's data directory (plan decision D8). Needs `adb root` (scripts/ci/ot-root.sh). It lists file names
 * and counts sentinel hits per file. It never prints or returns file contents. Whether root can read the directory at all
 * is plan spike SP-5; an unreadable directory is "unknown", never "absent".
 */
export interface ScanHit {
  readonly file: string;
  readonly sentinel: string;
  readonly count: number;
}

export interface DataScan {
  /** False when the directory could not be listed: nothing may be concluded from the hits. */
  readonly readable: boolean;
  readonly files: readonly string[];
  readonly hits: readonly ScanHit[];
}

export type Exec = (command: string) => Promise<string>;

/** Letters, digits, dot, underscore, slash, dash and SPACE (WebView store names such as "Local Storage" have spaces). */
const SAFE = /^[A-Za-z0-9._/ -]+$/;

/** A single-quoted shell word. Every path passed to a command goes through this, so spaces cannot split it. */
export function shellQuote(word: string): string {
  return `'${word.replace(/'/g, "'\\''")}'`;
}

/** Sentinels are made by sentinel.ts: lower-case letters, digits and dashes. Anything else is refused, not quoted. */
function checkSentinel(sentinel: string): void {
  if (!/^[a-z0-9-]{6,80}$/.test(sentinel)) throw new Error("data scan: sentinel outside [a-z0-9-]{6,80}");
}

/** Lines of `find <dir> -type f`; a line that is not an absolute path under the directory (an error text) is dropped. */
export function parseFileList(output: string, dir: string): string[] {
  return output
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith(`${dir}/`) && SAFE.test(l));
}

/** Lines of `grep -rc -F -e <s> <dir>`: `path:count`. Only a positive count is a hit. */
export function parseCounts(output: string, sentinel: string, dir: string): ScanHit[] {
  const hits: ScanHit[] = [];
  for (const line of output.split(/\r?\n/)) {
    const at = line.lastIndexOf(":");
    if (at < 1) continue;
    const file = line.slice(0, at);
    const count = Number(line.slice(at + 1));
    if (file.startsWith(`${dir}/`) && Number.isInteger(count) && count > 0) hits.push({ file, sentinel, count });
  }
  return hits;
}

export async function scanDataDir(dir: string, sentinels: readonly string[], exec: Exec = shell): Promise<DataScan> {
  if (!SAFE.test(dir)) throw new Error("data scan: directory outside the safe character set");
  for (const s of sentinels) checkSentinel(s);
  const listing = await exec(`find ${shellQuote(dir)} -type f 2>/dev/null; true`);
  const files = parseFileList(listing, dir);
  if (files.length === 0) return { readable: false, files, hits: [] };
  const hits: ScanHit[] = [];
  for (const sentinel of sentinels) {
    hits.push(
      ...parseCounts(await exec(`grep -rc -F -e ${sentinel} ${shellQuote(dir)} 2>/dev/null; true`), sentinel, dir),
    );
  }
  return { readable: true, files, hits };
}

/**
 * Fail-safe classifier: true only when the directory was read, held files, and no sentinel hit. An unreadable directory
 * answers false ("not shown to be absent"), so a missing root never passes an "absent" oracle.
 */
export function sentinelAbsent(scan: DataScan): boolean {
  return scan.readable && scan.files.length > 0 && scan.hits.length === 0;
}

/** True only when the directory was read and some file holds the sentinel. */
export function sentinelPresent(scan: DataScan, sentinel: string): boolean {
  return scan.readable && scan.hits.some((h) => h.sentinel === sentinel);
}

/** Relative names of the files that hold the sentinel (names only, never contents). */
export function holderNames(scan: DataScan, sentinel: string, dir: string): string[] {
  return scan.hits
    .filter((h) => h.sentinel === sentinel)
    .map((h) => h.file.slice(dir.length + 1))
    .sort();
}

/** Names of the files in a scan, for the evidence file (names only). */
export function fileNames(scan: DataScan, dir: string): string[] {
  return scan.files.map((f) => f.slice(dir.length + 1)).sort();
}
