import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  FIXTURE_PACKAGES,
  fixtureApkPath,
  installFixtureApk,
  parseFixtureManifest,
} from "../../fixtures/fixture-app.js";
import { adb, clearLogcat, dumpLogcat, shell } from "../../oracles/adb.js";
import { sleep } from "./kit.js";
import { denialLines, dispatchLines, parseSenderOutcomes, type SenderOutcome } from "./intent-outcome.js";

/**
 * The fixture sender for the OpenTodo intent cases (INTENT-001). The sender is the control package's exported
 * IntentSenderActivity (fixture-app/src/com/p3fixture/IntentSenderActivity.java). It runs as its own uid. Everything here is
 * one step of a probe: install, preflight, one send with its evidence. A failed START is a HARNESS ERROR, never a verdict.
 */

export const PKG = "app.opentodo";

export const FIXTURE_DIR = join(process.cwd(), ".cache", "fixture-apks");
export const CONTROL = FIXTURE_PACKAGES.control;
export const SENDER = `${CONTROL}/com.p3fixture.IntentSenderActivity`;
export const MESSAGE = "org.unifiedpush.android.connector.MESSAGE";

export interface Target {
  readonly label: string;
  readonly kind: "broadcast" | "activity";
  readonly cls: string;
  readonly action: string;
  readonly token: boolean;
}

/** The four OpenTodo components the intent case sends to. The class names come from the pinned manifest (aapt2 xmltree). */
export const TARGETS: readonly Target[] = [
  { label: "PushReceiver-wrong-token", kind: "broadcast", cls: `${PKG}.PushReceiver`, action: MESSAGE, token: true },
  { label: "AlarmReceiver", kind: "broadcast", cls: `${PKG}.AlarmReceiver`, action: "", token: false },
  {
    label: "NotificationActionReceiver",
    kind: "broadcast",
    cls: `${PKG}.NotificationActionReceiver`,
    action: "",
    token: false,
  },
  { label: "AlarmActivity", kind: "activity", cls: `${PKG}.AlarmActivity`, action: "", token: false },
];

/** Installs the control (the sender's package) from its fixture manifest entry, after a sha256 check. Returns the size. */
export async function installControl(): Promise<number> {
  const manifest = parseFixtureManifest(readFileSync(join(FIXTURE_DIR, "manifest.json"), "utf8"));
  const entry = manifest.find((e) => e.packageName === CONTROL);
  if (entry === undefined) throw new Error("HARNESS ERROR: the control package is not in the fixture manifest");
  const apk = fixtureApkPath(FIXTURE_DIR, entry);
  const digest = createHash("sha256").update(readFileSync(apk)).digest("hex");
  if (digest !== entry.sha256) throw new Error("HARNESS ERROR: the control APK does not match its manifest entry");
  await installFixtureApk(apk);
  return entry.size;
}

/** Removes the control again (the after hook of the case). */
export async function uninstallControl(): Promise<void> {
  await adb(["uninstall", CONTROL]).catch(() => undefined);
}

/**
 * Preflight: the control and its sender must be installed and resolvable. Writes the evidence to `dir` and throws a labelled
 * HARNESS ERROR when either is missing (a missing package makes START fail with -92 and logs nothing).
 */
export async function preflight(dir: string): Promise<void> {
  mkdirSync(dir, { recursive: true });
  const path = (await shell(`pm path ${CONTROL} 2>&1; true`)).trim();
  const resolve = (
    await shell(`cmd package resolve-activity --brief -c android.intent.category.DEFAULT -n ${SENDER} 2>&1; true`)
  ).trim();
  const dump = (await shell(`dumpsys package ${CONTROL} | grep -i -A3 IntentSender; true`)).trim();
  writeFileSync(
    join(dir, "preflight.txt"),
    `pm path:\n${path}\n\nresolve-activity:\n${resolve}\n\ndumpsys package:\n${dump}\n`,
    "utf8",
  );
  if (!path.startsWith("package:") || !resolve.includes("IntentSenderActivity")) {
    throw new Error("HARNESS ERROR: the control package or its sender activity is missing (see preflight.txt)");
  }
}

/** Counts of what an accepted intent would leave behind: alarms, notifications and the activity record. */
export async function effects(): Promise<{ alarms: number; notifications: number; alarmActivity: number }> {
  const num = async (cmd: string): Promise<number> => Number((await shell(`${cmd}; true`)).trim() || "0");
  return {
    alarms: await num(`dumpsys alarm | grep -c "${PKG}"`),
    notifications: await num(`dumpsys notification --noredact | grep -c "${PKG}"`),
    alarmActivity: await num(`dumpsys activity activities | grep -c "${PKG}.AlarmActivity"`),
  };
}

export interface SendResult {
  readonly target: Target;
  /** `am start -W` printed Status: ok (the sender's START). A false value is a harness error for this target. */
  readonly senderStarted: boolean;
  readonly outcome: SenderOutcome | undefined;
  readonly polls: number;
  /** The raw logcat of the window (after clearLogcat), as read by dumpLogcat. Saved by the caller. */
  readonly rawLogcat: string;
  /** Result codes of the START lines that name the sender (the harness check): any code other than 0 is a harness error. */
  readonly senderStartCodes: readonly string[];
  /** Result codes of the START lines that name the TARGET (the OS's answer about the component). */
  readonly targetStartCodes: readonly string[];
  readonly targetDispatched: boolean;
  readonly denials: readonly string[];
  readonly fatalInControl: number;
  readonly effects: { alarms: number; notifications: number; alarmActivity: number };
  readonly crashes: { fatal: number; anr: number };
}

const STARTS = /ActivityTaskManager|ActivityManager|BroadcastQueue/;

/** Crash and ANR lines of the OpenTodo package in a logcat text. Only counts leave this function. */
export function crashesIn(logcat: string): { fatal: number; anr: number } {
  const fatal = (
    logcat.match(new RegExp(`FATAL EXCEPTION[^\\n]*\\n[^\\n]*Process: ${PKG.replace(/\./g, "\\.")}`, "g")) ?? []
  ).length;
  const anr = (logcat.match(/ANR in app\.opentodo/g) ?? []).length;
  return { fatal, anr };
}

function codesOf(lines: readonly string[]): string[] {
  return lines.map((l) => /result code=(-?\d+)/.exec(l)?.[1]).filter((c): c is string => c !== undefined);
}

/** One send: clear, start the sender, poll its outcome (500 ms steps, up to 6 s), then read the window's evidence. */
export async function sendOnce(t: Target): Promise<SendResult> {
  const before = await effects();
  await clearLogcat();
  const extras = [
    `--es p3.kind ${t.kind}`,
    `--es p3.package ${PKG}`,
    `--es p3.class ${t.cls}`,
    ...(t.action === "" ? [] : [`--es p3.action ${t.action}`]),
    ...(t.token ? ["--es p3.key token", "--es p3.value probe-wrong-token"] : []),
  ];
  const started = await shell(`am start -W -n ${SENDER} ${extras.join(" ")} 2>&1; true`);
  const senderStarted = started.includes("Status: ok");
  let outcome: SenderOutcome | undefined;
  let polls = 0;
  if (senderStarted) {
    while (polls < 12 && outcome === undefined) {
      polls += 1;
      const mine = parseSenderOutcomes(await shell("logcat -d -s P3FIX:V 2>/dev/null; true")).filter(
        (o) => o.target === t.cls,
      );
      outcome = mine[mine.length - 1];
      if (outcome === undefined) await sleep(500);
    }
  }
  const rawLogcat = (await dumpLogcat()).toString("utf8");
  const simple = t.cls.split(".").pop() ?? t.cls;
  const senderLines = rawLogcat.split(/\r?\n/).filter((l) => l.includes(CONTROL) && STARTS.test(l));
  const targetStartLines = rawLogcat
    .split(/\r?\n/)
    .filter((l) => l.includes(`${PKG}/`) && l.includes(simple) && /ActivityTaskManager|ActivityManager/.test(l));
  const dispatched = dispatchLines(rawLogcat, simple).length > 0;
  const after = await effects();
  const fatalInControl = (rawLogcat.match(new RegExp(`Process: ${CONTROL.replace(/\./g, "\\.")}`, "g")) ?? []).length;
  return {
    target: t,
    senderStarted,
    outcome,
    polls,
    rawLogcat,
    senderStartCodes: codesOf(senderLines),
    targetStartCodes: codesOf(targetStartLines),
    targetDispatched: dispatched,
    denials: denialLines(rawLogcat, simple),
    fatalInControl,
    effects: {
      alarms: after.alarms - before.alarms,
      notifications: after.notifications - before.notifications,
      alarmActivity: after.alarmActivity - before.alarmActivity,
    },
    crashes: crashesIn(rawLogcat),
  };
}
