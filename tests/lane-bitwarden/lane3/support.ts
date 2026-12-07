import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FIXTURE_PACKAGES } from "../../../src/fixtures/fixture-app.js";
import {
  buildSenderCommand,
  type SenderReport,
  type SenderSpec,
  parseSenderLog,
} from "../../../src/fixtures/intent-sender.js";
import { type ComponentKind, parseManifestComponents } from "../../../src/mobile/artefact/aapt.js";
import { dumpManifest } from "../../../src/mobile/bitwarden/manifest.js";
import { readAppIdentity } from "../../../src/mobile/pins.js";
import { adb, shell } from "../../../src/oracles/adb.js";
import { apkPath } from "../support.js";

/**
 * Shared pieces of the Bitwarden lane 3 specs (docs/plans/2026-12-07-p3-bw-lane3.md). Discovery records only: every probe
 * writes its evidence under one folder per probe, under the Bitwarden run folder. Dumps are scrubbed of every secret value
 * before they are written (the caller names the values). Notes never carry a value, only lengths, counts and verdict words.
 */

const RUN_ROOT = join(process.cwd(), "artifacts", "bitwarden", "run");

/** One evidence folder under the Bitwarden run folder. Created on first use. */
export function runDir(name: string): string {
  const dir = join(RUN_ROOT, name);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** A note line in the folder's notes file and in the console. */
export function noter(dir: string): (line: string) => void {
  const file = join(dir, "notes.txt");
  return (line: string): void => {
    appendFileSync(file, `${line}\n`, "utf8");
    console.log(`[lane3] ${line}`);
  };
}

/** Replaces every given value by a marker. Empty values are ignored, so a missing secret never blanks a dump. */
export function scrubbed(text: string, values: readonly string[]): string {
  let out = text;
  for (const value of values) {
    if (value.length > 0) out = out.split(value).join("<scrubbed>");
  }
  return out;
}

/** Writes a dump after scrubbing it. The file name is the only label that reaches the folder. */
export function saveDump(dir: string, file: string, text: string, secrets: readonly string[]): void {
  writeFileSync(join(dir, file), scrubbed(text, secrets), "utf8");
}

export const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The full class name of the Bitwarden component whose name ends with `endsWith`, read from the pinned APK's own manifest
 * (`aapt2 dump xmltree`). Nothing is guessed: a component that is not in the manifest is an error.
 */
export async function componentOf(kind: ComponentKind, endsWith: string): Promise<string> {
  const pkg = readAppIdentity(process.cwd(), "bitwarden").appPackage;
  const tree = await dumpManifest(apkPath());
  const hit = parseManifestComponents(tree, pkg).find((c) => c.kind === kind && c.name.endsWith(endsWith));
  if (hit === undefined) throw new Error(`manifest: no ${kind} ending in ${endsWith} (harness)`);
  return hit.name;
}

/** Starts the fixture sender with one intent. The command is built and validated by intent-sender.ts. */
export async function sendFromFixture(spec: SenderSpec): Promise<string> {
  return shell(buildSenderCommand(FIXTURE_PACKAGES.sender, spec));
}

/** The sender's own log lines since the last clear (P3FIX tag). Key names and lengths only. */
export async function senderReport(): Promise<SenderReport> {
  return parseSenderLog((await adb(["logcat", "-d", "-s", "P3FIX:V"])).toString("utf8"));
}

export async function clearLogcat(): Promise<void> {
  await adb(["logcat", "-c"]);
}

/** The uid and groups of the adb shell, for the record (this is the caller the target sees when it is the shell). */
export async function shellIdentity(): Promise<string> {
  return (await shell("id")).trim();
}
