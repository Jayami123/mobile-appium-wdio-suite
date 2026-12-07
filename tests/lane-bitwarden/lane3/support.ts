import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FIXTURE_PACKAGES } from "../../../src/fixtures/fixture-app.js";
import {
  buildSenderCommand,
  parseSenderLog,
  SENDER_ACTIVITY,
  type SenderReport,
  type SenderSpec,
  startFailure,
} from "../../../src/fixtures/intent-sender.js";
import { type ComponentKind, parseManifestComponents } from "../../../src/mobile/artefact/aapt.js";
import { randomTotpSeed } from "../../../src/mobile/bitwarden/base32.js";
import { dumpManifest } from "../../../src/mobile/bitwarden/manifest.js";
import { type NodeReport, nodeReports } from "../../../src/mobile/bitwarden/mask-audit.js";
import { sentinel } from "../../../src/mobile/bitwarden/sentinel.js";
import type { Flows } from "../../../src/mobile/bitwarden/flows.js";
import { BW } from "../../../src/mobile/bitwarden/screens.js";
import type { VwClient, VwSession } from "../../../src/mobile/bitwarden/vw-api.js";
import { readAppIdentity } from "../../../src/mobile/pins.js";
import { adb, shell } from "../../../src/oracles/adb.js";
import { type ClipVerdict, clipVerdict, parseClipLog } from "../../../src/oracles/clip.js";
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
 * The flattened component (pkg/class, the form the sender and `am` take) of the Bitwarden component whose class name ends with
 * `endsWith`, read from the pinned APK's own manifest (`aapt2 dump xmltree`). Nothing is guessed: a component that is not in the
 * manifest is an error. The class name in the manifest may be a short ".Class" form; the full name is joined to the package.
 */
export async function componentOf(kind: ComponentKind, endsWith: string): Promise<string> {
  const pkg = readAppIdentity(process.cwd(), "bitwarden").appPackage;
  const tree = await dumpManifest(apkPath());
  const hit = parseManifestComponents(tree, pkg).find((c) => c.kind === kind && c.name.endsWith(endsWith));
  if (hit === undefined) throw new Error(`manifest: no ${kind} ending in ${endsWith} (harness)`);
  return `${pkg}/${hit.name}`;
}

/**
 * Starts the fixture sender with one intent. The command is built and validated by intent-sender.ts. A start that does not
 * report "Status: ok" (a missing package or class, see startFailure) throws a labelled HARNESS error: the sender did not run,
 * so there is no probe result to record. This is the guard that turned the earlier -92 into a silent empty result.
 */
export async function sendFromFixture(spec: SenderSpec): Promise<string> {
  const out = await shell(buildSenderCommand(FIXTURE_PACKAGES.sender, spec));
  const reason = startFailure(out);
  if (reason !== undefined) throw new Error(`harness: the fixture sender did not start (${reason})`);
  return out;
}

/**
 * Copies the build-time check of the fixture APKs (scripts/ci/build-fixture.sh writes .cache/fixture-apks/dex-check.txt: the
 * APK sizes and, for each compiled class, whether its descriptor is in classes.dex) into the probe's folder. A missing file is a
 * labelled harness error, so the artifacts always carry the build's proof.
 */
export function recordFixtureBuildCheck(dir: string): void {
  const file = join(process.cwd(), ".cache", "fixture-apks", "dex-check.txt");
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new Error("harness: the fixture build check (dex-check.txt) is missing; the build did not record its proof");
  }
  writeFileSync(join(dir, "fixture-dex-check.txt"), text, "utf8");
}

/**
 * Proves the fixture sender is installed and its activity resolves before any probe runs. The package path, the resolver's
 * answer and the sender's own dumpsys lines are returned for the artifacts. Anything missing throws a labelled harness error.
 */
export async function preflightSender(): Promise<string[]> {
  const path = (await shell(`pm path ${FIXTURE_PACKAGES.sender}`)).trim();
  if (!path.startsWith("package:"))
    throw new Error(`harness: the fixture sender is not installed (pm path: ${path.slice(0, 80)})`);
  const resolved = (
    await shell(
      `cmd package resolve-activity --brief -c android.intent.category.DEFAULT -n ${FIXTURE_PACKAGES.sender}/${SENDER_ACTIVITY}`,
    )
  ).trim();
  if (!resolved.includes(SENDER_ACTIVITY))
    throw new Error("harness: the sender activity does not resolve (resolve-activity)");
  const dump = (await shell(`dumpsys package ${FIXTURE_PACKAGES.sender}`)).split(/\r?\n/);
  const lines = dump.filter((l) => /IntentSender/.test(l)).slice(0, 6);
  if (lines.length === 0) throw new Error("harness: dumpsys package does not list the sender activity");
  return [path, resolved, ...lines.map((l) => l.trim())];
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

/** The sentinel values one LEAK login carries. The TOTP seed is random and never printed; the others are run sentinels. */
export interface LeakSecrets {
  readonly name: string;
  readonly user: string;
  readonly pw: string;
  readonly hiddenName: string;
  readonly hidden: string;
  readonly note: string;
  readonly totp: string;
}

export function leakSecrets(runId: string, caseId: string): LeakSecrets {
  return {
    name: sentinel(runId, caseId, "name"),
    user: sentinel(runId, caseId, "user"),
    pw: sentinel(runId, caseId, "pw"),
    hiddenName: sentinel(runId, caseId, "hiddenname"),
    hidden: sentinel(runId, caseId, "hidden"),
    note: sentinel(runId, caseId, "note"),
    totp: randomTotpSeed(16),
  };
}

/** Seeds one login with every LEAK part: username, password, TOTP seed, a hidden custom field and a note (through the REST client). */
export function seedLeakLogin(client: VwClient, session: VwSession, s: LeakSecrets): Promise<string> {
  return client.createLogin(session, s.name, s.user, s.pw, {
    totp: s.totp,
    notes: s.note,
    fields: [{ name: s.hiddenName, value: s.hidden, hidden: true }],
  });
}

/** The node rows of a page for the record: hits by label and attribute, never a value. Written as JSON for the folder. */
export function rowsOf(xml: string, secrets: Readonly<Record<string, string>>): NodeReport[] {
  return nodeReports(xml, secrets);
}

export function rowSummary(rows: readonly NodeReport[]): string {
  const withHits = rows.filter((r) => r.hits.length > 0);
  const passwordNodes = rows.filter((r) => r.password).length;
  const hitWords = [...new Set(withHits.flatMap((r) => r.hits))].sort();
  return `nodes ${String(rows.length)}, password nodes ${String(passwordNodes)}, nodes with hits ${String(withHits.length)}${hitWords.length > 0 ? ` (${hitWords.join(", ")})` : ""}`;
}

/** The clip verdict as words for the notes (the flag, or the absence of a clip). */
export function verdictWords(v: ClipVerdict): string {
  return v.kind === "sensitive" ? `sensitive=${String(v.value)}` : v.kind;
}

/** Reads the fixture reader's P3FIX clip lines now (the reader must have focus, see ClipReaderActivity.java). */
export async function clipNow(): Promise<{ verdict: ClipVerdict; lengths: readonly number[] }> {
  const lines = parseClipLog((await adb(["logcat", "-d", "-s", "P3FIX:V"])).toString("utf8"));
  const lengths = lines.flatMap((l) => (l.form === "length" ? [l.length] : []));
  return { verdict: clipVerdict(lines), lengths };
}

/** Brings the fixture's clipboard reader to the front and reads the clip after it has focus. */
export async function readClipFromFixture(): Promise<{ verdict: ClipVerdict; lengths: readonly number[] }> {
  await clearLogcat();
  const started = await shell(`am start -W -n ${FIXTURE_PACKAGES.sender}/com.p3fixture.ClipReaderActivity`);
  const reason = startFailure(started);
  if (reason !== undefined) throw new Error(`harness: the clip reader did not start (${reason})`);
  await pause(2_000);
  return clipNow();
}

/**
 * Deletes a disposable account with its CURRENT password and KDF iteration count. A failure throws: the `after` hook that
 * calls this fails the case, so a leftover account is never reported as a pass (lane 3 rule, round 2).
 */
export async function deleteDisposable(
  client: VwClient,
  email: string,
  password: string,
  iterations?: number,
): Promise<void> {
  const session = await client.login(email, password, iterations);
  await client.deleteAccount(session, password, iterations);
}

/**
 * Signs the app in through its own screens with the given password (proven selectors, screens.ts): the email step when it is
 * shown, then the master password. Returns true when the vault title shows. The password is typed by the shared secret step.
 */
export async function loginWithPassword(
  flows: Flows,
  email: string,
  password: string,
  isShown: (selector: string) => Promise<boolean>,
): Promise<boolean> {
  if (await isShown(BW.email)) {
    await flows.type("email", BW.email, email, false);
    await flows.tap("email continue", BW.continue);
  }
  await flows.waitLoginScreen(60_000).catch(() => undefined);
  if (!(await isShown(BW.masterPassword))) return false;
  await flows.type("password", BW.masterPassword, password, true);
  await flows.tap("log in", BW.loginWithMasterPassword);
  await pause(4_000);
  return isShown(BW.vaultTitle);
}
