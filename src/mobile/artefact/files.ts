import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adb, shell } from "../../oracles/adb.js";
import { queryRows } from "./mediastore.js";
import { isQaOwnedName } from "./sentinel.js";
import { deviceSh, quoted, type Sh } from "./sh.js";

/** Where the system picker lists files from and where the lane's fixtures go. */
export const DOWNLOAD_DIR = "/sdcard/Download";

/**
 * Pushes bytes to /sdcard/Download under a QA-owned name, announces them to MediaStore, and waits (bounded) until the
 * media store lists the name. The host temp file is removed. Same route as the smoke fixture (F6): adb push, then
 * MEDIA_SCANNER_SCAN_FILE. A zero-byte file may never be listed: that is reported by `listed`, not thrown.
 */
export async function placeBytes(
  name: string,
  bytes: Buffer,
  sh: Sh = deviceSh,
  waitMs = 20_000,
): Promise<{ readonly path: string; readonly listed: boolean }> {
  if (!isQaOwnedName(name)) throw new Error("place: the name is not QA-owned");
  const dir = mkdtempSync(join(tmpdir(), "p3af-"));
  const local = join(dir, name);
  const path = `${DOWNLOAD_DIR}/${name}`;
  try {
    writeFileSync(local, bytes);
    await adb(["push", local, path], 120_000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  await sh(`am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file://${path}`);
  const until = Date.now() + waitMs;
  for (;;) {
    if ((await queryRows(sh, `_display_name='${name}'`)).length > 0) return { path, listed: true };
    if (Date.now() > until) return { path, listed: false };
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

/** Free bytes on /sdcard, from `df -k`. Undefined when the output is not what is expected (callers then skip sizes). */
export async function freeBytes(sh: Sh = deviceSh): Promise<number | undefined> {
  const out = await sh("df -k /sdcard");
  const row = out.trim().split(/\r?\n/).at(-1)?.trim().split(/\s+/);
  const available = row === undefined ? undefined : Number(row[3]);
  return available !== undefined && Number.isFinite(available) ? available * 1024 : undefined;
}

/** SHA-256 of a device file, hex; undefined if the file is absent. Only a digest leaves the device, never contents. */
export async function deviceSha256(path: string, sh: Sh = deviceSh): Promise<string | undefined> {
  const out = (await sh(`sha256sum ${quoted(path)} 2>/dev/null; echo`)).trim();
  const m = /^([0-9a-f]{64})\b/.exec(out);
  return m?.[1];
}

export async function deviceSize(path: string, sh: Sh = deviceSh): Promise<number | undefined> {
  const out = (await sh(`stat -c %s ${quoted(path)} 2>/dev/null; echo`)).trim();
  return /^\d+$/.test(out) ? Number(out) : undefined;
}

/** Pulls a device file to the host as a Buffer (small files only: the callers check the size first). */
export async function pullBytes(path: string, maxBytes = 64 * 1024 * 1024): Promise<Buffer> {
  const size = await deviceSize(path);
  if (size === undefined) throw new Error("pull: the file is absent");
  if (size > maxBytes) throw new Error("pull: the file is larger than the limit");
  return adb(["exec-out", `cat ${quoted(path)}`], 120_000);
}

export async function removeFromDownloads(name: string, sh: Sh = shell): Promise<void> {
  if (!isQaOwnedName(name)) throw new Error("remove: the name is not QA-owned");
  await sh(`rm -f ${quoted(`${DOWNLOAD_DIR}/${name}`)}`);
}
