import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { FIXTURE_PACKAGES } from "../../../src/fixtures/fixture-app.js";
import {
  buildSenderCommand,
  parseSenderLog,
  SENDER_ACTIVITY,
  type SenderReport,
  type SenderSpec,
  startFailure,
} from "../../../src/fixtures/intent-sender.js";
import { aapt2, type ComponentKind, parseManifestComponents } from "../../../src/mobile/artefact/aapt.js";
import { randomTotpSeed } from "../../../src/mobile/bitwarden/base32.js";
import { dumpManifest } from "../../../src/mobile/bitwarden/manifest.js";
import { type NodeReport, nodeReports } from "../../../src/mobile/bitwarden/mask-audit.js";
import { sentinel } from "../../../src/mobile/bitwarden/sentinel.js";
import type { Flows } from "../../../src/mobile/bitwarden/flows.js";
import { alertAccept } from "../../../src/mobile/bitwarden/alert.js";
import { BW } from "../../../src/mobile/bitwarden/screens.js";
import { base32Decode, totp, waitForFreshStepMs } from "../../../src/mobile/bitwarden/totp.js";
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
/**
 * The raw evidence of the fixture sender, written BEFORE any assertion: every command's raw output (a failure is written as its
 * error), so the artifacts show what the device said. Host side: the built APK's manifest (aapt2) and its listing (unzip). The
 * control activity (ClipReaderActivity, same APK) and a start of the sender with no extras are recorded too, so a class-loading
 * failure can be told from a resolution failure. Returns the file's text; the caller asserts on it afterwards.
 */
export async function senderEvidence(dir: string): Promise<string> {
  const sender = FIXTURE_PACKAGES.sender;
  const apk = join(process.cwd(), ".cache", "fixture-apks", `${sender}.apk`);
  const run = async (label: string, fn: () => Promise<string>): Promise<[string, string]> => {
    try {
      return [label, await fn()];
    } catch (error) {
      return [label, `ERROR: ${error instanceof Error ? error.message : "unknown"}`];
    }
  };
  const sections = [
    await run("pm path", () => shell(`pm path ${sender}`)),
    await run("pm list packages -f com.p3probe", () => shell("pm list packages -f com.p3probe")),
    await run("cmd package resolve-activity --brief -c DEFAULT -n <sender activity>", () =>
      shell(`cmd package resolve-activity --brief -c android.intent.category.DEFAULT -n ${sender}/${SENDER_ACTIVITY}`),
    ),
    await run("pm dump <sender> | head -200", () => shell(`pm dump ${sender} | head -200`)),
    await run("am start -W -n <sender activity> (no extras: class loading only)", () =>
      shell(`am start -W -n ${sender}/${SENDER_ACTIVITY}`),
    ),
    await run("am start -W -n <ClipReaderActivity> (same APK, control)", () =>
      shell(`am start -W -n ${sender}/com.p3fixture.ClipReaderActivity`),
    ),
    await run("logcat -d | grep (ActivityTaskManager, AndroidRuntime, P3FIX)", () =>
      shell("logcat -d -t 600 | grep -E 'IntentSender|ClipReader|AndroidRuntime|P3FIX|ActivityTaskManager' | tail -60"),
    ),
    await run("aapt2 dump xmltree --file AndroidManifest.xml (built APK)", () =>
      Promise.resolve(aapt2(["dump", "xmltree", "--file", "AndroidManifest.xml", apk])),
    ),
    await run("unzip -l (built APK)", () => Promise.resolve(execFileSync("unzip", ["-l", apk], { encoding: "utf8" }))),
  ];
  const text = sections.map(([label, out]) => `== ${label}\n${out.trimEnd()}\n`).join("\n");
  writeFileSync(join(dir, "sender-evidence.txt"), text, "utf8");
  return text;
}

/**
 * Asserts on the evidence written by senderEvidence: the package is installed (pm path), the activity resolves (resolve-activity),
 * and the built manifest names the activity. The dumpsys listing is NOT asserted: dumpsys lists only activities with an intent
 * filter, and the sender has none. Each missing piece throws a labelled harness error.
 */
export function assertSenderEvidence(text: string): void {
  const section = (label: string): string => {
    const start = text.indexOf(`== ${label}`);
    if (start < 0) return "";
    const next = text.indexOf("\n== ", start + 1);
    return text.slice(start, next < 0 ? undefined : next);
  };
  if (!/package:/.test(section("pm path")))
    throw new Error("harness: the fixture sender is not installed (see sender-evidence.txt, pm path)");
  if (!section("cmd package resolve-activity").includes(SENDER_ACTIVITY))
    throw new Error("harness: the sender activity does not resolve (see sender-evidence.txt, resolve-activity)");
  if (!section("aapt2 dump xmltree").includes(SENDER_ACTIVITY))
    throw new Error("harness: the built sender manifest does not name the activity (see sender-evidence.txt)");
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
  // Focus must leave the reader first: a start of a reader that is already on top does not change focus, so the reader
  // logs nothing and the read is void (round 10: the 12-s read after a read at the copy returned no line at all).
  await shell("input keyevent KEYCODE_HOME");
  await pause(1_000);
  await clearLogcat();
  const started = await shell(`am start -W -n ${FIXTURE_PACKAGES.sender}/com.p3fixture.ClipReaderActivity`);
  const reason = startFailure(started);
  if (reason !== undefined) throw new Error(`harness: the clip reader did not start (${reason})`);
  await pause(2_000);
  return clipNow();
}

/**
 * Waits for the vault screen after the vault tab is tapped. The vault shows its root ("My vault") or the Logins list the app was
 * on before (the app keeps its last sub-list). Either is the vault screen, and the wait returns the title it saw. A timeout throws a
 * labelled error that names the title last seen (the page title text, not a secret).
 */
export async function waitVaultTitle(timeoutMs = 30_000): Promise<"My vault" | "Logins"> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    for (const title of ["My vault", "Logins"] as const) {
      const shown = await browser
        .$(`android=new UiSelector().resourceId("PageTitleLabel").text("${title}")`)
        .isDisplayed()
        .catch(() => false);
      if (shown) return title;
    }
    const last = await browser
      .$('android=new UiSelector().resourceId("PageTitleLabel")')
      .getText()
      .catch(() => "none");
    if (Date.now() > end)
      throw new Error(
        `vault screen: neither "My vault" nor "Logins" within ${String(timeoutMs / 1000)} s (last title: ${last})`,
      );
    await pause(1_000);
  }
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
  totpKey?: string,
): Promise<void> {
  let session: VwSession;
  if (totpKey === undefined) {
    session = await client.login(email, password, iterations);
  } else {
    // A two-step account refuses a password grant without a code (lane 1 SESS-002 uses the same form fields). The code is
    // taken from a fresh TOTP step, so a code already used by the probe is never sent again.
    const wait = waitForFreshStepMs(Date.now());
    if (wait > 0) await pause(wait);
    const code = totp(base32Decode(totpKey), Date.now());
    const res = await client.tryLogin(
      email,
      password,
      { twoFactorToken: code, twoFactorProvider: "0", twoFactorRemember: "0" },
      iterations,
    );
    if (res.session === undefined)
      throw new Error(`cleanup: the two-step login was refused (status ${String(res.status)})`);
    session = res.session;
  }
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

/**
 * Waits for the two-step (TOTP) field or an error alert, whichever the app shows first. An error alert can cover the field (the
 * replayed-callback runs of INTENT-001 showed "TOTP code is not a number" over the two-step screen), so the field alone is not the
 * only state. Returns which one was seen; a timeout throws a labelled error.
 */
export async function waitTwoStepOrAlert(timeoutMs = 60_000): Promise<"field" | "alert"> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    if (
      await browser
        .$(BW.twoStepCode)
        .isDisplayed()
        .catch(() => false)
    )
      return "field";
    if (
      await browser
        .$(BW.alertTitle)
        .isDisplayed()
        .catch(() => false)
    )
      return "alert";
    if (Date.now() > end) throw new Error(`two-step screen or alert: neither within ${String(timeoutMs / 1000)} s`);
    await pause(1_000);
  }
}

/**
 * Dismisses the error alert shown now, with the accept label read from its own page source (alert.ts alertAccept); the resource
 * id is the fallback when no label sits at the button's bounds. Returns the refusal text (the content node) for the record.
 */
export async function dismissAlertFromDump(dir: string, file: string): Promise<string> {
  const xml = await browser.getPageSource();
  saveDump(dir, file, xml, []);
  const accept = alertAccept(xml);
  if (accept === undefined) throw new Error("harness: an alert was expected but its accept button is not in the dump");
  const selector =
    accept.label === undefined ? BW.alertOkay : `android=new UiSelector().description(${JSON.stringify(accept.label)})`;
  const content = await browser
    .$(BW.alertContent)
    .getText()
    .catch(() => "");
  await browser.$(selector).click();
  await pause(1_000);
  return content;
}
