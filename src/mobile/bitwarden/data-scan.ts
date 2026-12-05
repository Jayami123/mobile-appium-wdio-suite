import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adb, shell } from "../../oracles/adb.js";

/**
 * Root scan of an app's private storage for sentinel values (D9). Patterns go to the device through a file in /data/local/tmp
 * that is deleted afterwards, never on a command line. The result is file names and counts only: contents are never printed.
 * Needs adb root (the lane's device preparation sets it).
 */
export interface ScanDevice {
  shell(command: string): Promise<string>;
  push(localPath: string, remotePath: string): Promise<void>;
}

export const ADB_DEVICE: ScanDevice = {
  shell,
  push: async (local, remote) => {
    await adb(["push", local, remote]);
  },
};

export interface FileHit {
  readonly file: string;
  readonly count: number;
}

/** Parses `grep -c` output of several files ("path:count"), keeps the files with a count above 0. */
export function parseHits(output: string): FileHit[] {
  const hits: FileHit[] = [];
  for (const line of output.split(/\r?\n/)) {
    const i = line.lastIndexOf(":");
    if (i <= 0) continue;
    const count = Number(line.slice(i + 1));
    if (Number.isInteger(count) && count > 0) hits.push({ file: line.slice(0, i), count });
  }
  return hits;
}

const SAFE_DIR = /^\/data\/[A-Za-z0-9_./-]+$/;

/** Counts one sentinel in every file under `dir`. Never logs the sentinel. */
export async function scanDir(device: ScanDevice, dir: string, value: string, id: string): Promise<FileHit[]> {
  if (!SAFE_DIR.test(dir)) throw new Error("data-scan: the directory is outside /data");
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error("data-scan: the pattern id must be alphanumeric");
  const local = mkdtempSync(join(tmpdir(), "bwscan-"));
  const file = join(local, "pattern");
  const remote = `/data/local/tmp/bwscan-${id}`;
  const outcome = await (async (): Promise<{ hits: FileHit[] } | { error: unknown }> => {
    try {
      writeFileSync(file, `${value}\n`, "utf8");
      await device.push(file, remote);
      const out = await device.shell(`find ${dir} -type f -exec grep -a -c -F -f ${remote} {} + 2>/dev/null; true`);
      return { hits: parseHits(out) };
    } catch (error) {
      return { error };
    }
  })();
  rmSync(local, { recursive: true, force: true });
  try {
    await device.shell(`rm -f ${remote}`);
  } catch {
    throw new Error("CLEANUP FAILED: data-scan, the pattern file on the device was not removed");
  }
  if ("error" in outcome) throw outcome.error instanceof Error ? outcome.error : new Error("data-scan failed");
  return outcome.hits;
}

/** Every directory and value; the report holds file names and counts, labelled by the caller's own value name. */
export async function scanAll(
  device: ScanDevice,
  dirs: readonly string[],
  values: Readonly<Record<string, string>>,
): Promise<Record<string, FileHit[]>> {
  const out: Record<string, FileHit[]> = {};
  let n = 0;
  for (const [label, value] of Object.entries(values)) {
    const hits: FileHit[] = [];
    for (const dir of dirs) hits.push(...(await scanDir(device, dir, value, String(n++))));
    out[label] = hits;
  }
  return out;
}
