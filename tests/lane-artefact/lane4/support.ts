// Lane 4 shared helpers (permanent). Used by the case specs and by the discovery specs under disc/.
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  FIXTURE_PACKAGES,
  fixtureApkPath,
  installFixtureApk,
  parseFixtureManifest,
} from "../../../src/fixtures/fixture-app.js";
import { largestInnerNode, parseBounds } from "../../../src/mobile/artefact/probe-nodes.js";
import { pidOf } from "../../../src/mobile/artefact/process-death.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { adb, dumpLogcat, shell } from "../../../src/oracles/adb.js";
import { noter, runDir, saveBytes, saveShot, saveText } from "../lane3/support.js";

/**
 * Shared pieces of the lane 4 discovery probes (docs/plans/2026-12-07-p3-af-lane4.md). The probes only RECORD: page
 * source, screenshots, logcat slices, meminfo, pids and cache listings go under one folder per probe. No probe asserts
 * product behaviour. A screen with no proven selector is dumped and the probe stops with a labelled note.
 */

export { noter, saveBytes, saveShot, saveText };

/** One evidence folder under the artefact run folder (permanent specs use this name). */
export const runDirOf = (name: string): string => runDir(name);

/** One evidence folder for a probe, under the artefact run folder. */
export const discDir = (name: string): string => runDir(name);

export const CONTROL = FIXTURE_PACKAGES.control;
export const ARTEFACT = "com.chethan616.clearpdf";
/** The exported preview activity of the pinned release (AndroidManifest.xml, `.preview.QuickPreviewActivity`). */
export const PREVIEW_COMPONENT = `${ARTEFACT}/${ARTEFACT}.preview.QuickPreviewActivity`;
export const CACHE = `/data/data/${ARTEFACT}/cache`;
export const FILES = `/data/data/${ARTEFACT}/files`;
const FIXTURE_DIR = join(process.cwd(), ".cache", "fixture-apks");

/** A single-quoted shell word. The safe-set quoting in sh.ts refuses the ':' that URIs need. */
export const shq = (word: string): string => `'${word.replace(/'/g, `'\\''`)}'`;

/** A fresh local folder for files that go to the device with `adb push`. */
export function localTempDir(): string {
  return mkdtempSync(join(tmpdir(), "p3af-l4-"));
}

/** Installs the control fixture from its manifest entry, checking the APK's SHA-256 first. */
export async function installControl(note: (line: string) => void): Promise<void> {
  const entry = parseFixtureManifest(readFileSync(join(FIXTURE_DIR, "manifest.json"), "utf8")).find(
    (e) => e.packageName === CONTROL,
  );
  if (entry === undefined) throw new Error("the control package is not in the fixture manifest (harness)");
  const apk = fixtureApkPath(FIXTURE_DIR, entry);
  if (createHash("sha256").update(readFileSync(apk)).digest("hex") !== entry.sha256) {
    throw new Error("the control APK does not match its manifest entry (harness)");
  }
  await installFixtureApk(apk);
  note(`installed the control, ${String(entry.size)} bytes`);
}

/**
 * The device must already be rooted by the harness (prepare.ts runs `ensureRoot` for the artefact lane). Specs may not
 * call the root helper themselves (src/mobile/prepare.test.ts keeps it to three files), so this only checks uid 0.
 */
export async function requireRoot(note: (line: string) => void): Promise<void> {
  const id = await shell("id");
  note(`id as the harness left the device: ${id.trim()}`);
  if (!id.includes("uid=0")) throw new Error("the device is not rooted by the harness (harness)");
}

/** The package manager's view of a package's uid (no root needed). */
export async function uidLine(pkg: string): Promise<string> {
  return (await shell(`pm list packages -U ${pkg}`)).trim();
}

/**
 * Plants a file in an Artefact folder as root, owned by Artefact's uid, so that the app can read it. Root is used only
 * for this planting, before the unprivileged intent probes. The contents are a QA marker, never a secret.
 */
export async function plantAsRoot(note: (line: string) => void, path: string, bytes: Buffer): Promise<void> {
  const local = join(localTempDir(), "plant.bin");
  writeFileSync(local, bytes);
  const remote = `/data/local/tmp/p3af-l4-${String(Date.now())}`;
  await adb(["push", local, remote]);
  await shell(
    `cp ${shq(remote)} ${shq(path)} && chown $(stat -c %u /data/data/${ARTEFACT}) ${shq(path)} && rm -f ${shq(remote)}`,
  );
  note(`planted ${path} (${String(bytes.length)} bytes)`);
}

/** The cache, share, files and Documents folders as root sees them, with every file's path. */
export async function listing(): Promise<string> {
  return shell(
    `for d in ${CACHE} ${CACHE}/share ${FILES} ${FILES}/Documents ${FILES}/Created; do echo "== $d"; ls -la $d 2>&1; done; ` +
      `find ${FILES} ${CACHE} -type f 2>/dev/null | sort`,
  );
}

/** The lines a probe reads from logcat: its own tag, activity starts, fatal errors, ANRs and file URI refusals. */
export function relevantLog(log: string): string[] {
  return log
    .split(/\r?\n/)
    .filter((line) => /P3FIX|FATAL|ANR in|ActivityTaskManager.*START|FileUriExposed|QuickPreview|clearpdf/.test(line));
}

/** Saves the whole logcat for one step and returns its relevant lines. The caller clears the buffers first. */
export async function logSlice(dir: string, file: string, note: (line: string) => void): Promise<string[]> {
  const log = (await dumpLogcat()).toString("utf8");
  saveText(dir, file, log);
  const lines = relevantLog(log);
  note(`${file}: ${String(lines.length)} relevant lines`);
  return lines;
}

/** The pid of a package, or undefined. Unprivileged. */
export async function pidNow(pkg: string): Promise<number | undefined> {
  return pidOf(deviceSh, pkg);
}

/** The TOTAL PSS line of `dumpsys meminfo`, in kB (undefined when the package is not running). */
export async function totalPssKb(pkg: string): Promise<number | undefined> {
  const out = await shell(`dumpsys meminfo ${pkg}`);
  const m = /TOTAL(?: PSS)?:?\s+(\d+)/.exec(out);
  return m?.[1] === undefined ? undefined : Number(m[1]);
}

/**
 * The page's box, anchored to the largest inner node of the viewer (the case list's tap anchor, the same rule as lane 3).
 * A DEVIATION: the viewer exposes no node per widget or link, so a probe taps a point computed from this box and logs it.
 */
export function pageBox(
  xml: string,
  screenArea: number,
): { left: number; top: number; right: number; bottom: number } | undefined {
  const node = largestInnerNode(xml, screenArea);
  return node === undefined ? undefined : parseBounds(node.bounds);
}
