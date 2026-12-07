import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { aapt2 } from "../../../../src/mobile/artefact/aapt.js";
import {
  FIXTURE_PACKAGES,
  fixtureApkPath,
  installFixtureApk,
  parseFixtureManifest,
} from "../../../../src/fixtures/fixture-app.js";
import { adb, clearLogcat, dumpLogcat, shell } from "../../../../src/oracles/adb.js";
import {
  bmgrBackupNow,
  bmgrEnable,
  bmgrEnabled,
  type BmgrEnabled,
  dumpsysBackup,
  listDataset,
  parseDatasetListing,
  parseEverBackedUp,
} from "../../../../src/oracles/backup.js";
import {
  parseSenderOutcomes,
  refusalVerdict,
  denialLines,
  dispatchLines,
  type SenderOutcome,
} from "../../../../src/mobile/opentodo/intent-outcome.js";
import {
  coversRequiredDomains,
  manifestLiteral,
  manifestResourceRef,
  parseExcludes,
  resourceFile,
} from "../../../../src/mobile/opentodo/backup-rules.js";
import { sleep } from "../../../../src/mobile/opentodo/kit.js";
import { crashCount, PKG } from "../../lane2/helpers.js";
import { DISC_DIR, discLine } from "./support.js";

/**
 * TEMPORARY discovery (remove before the PR is marked ready). OpenTodo lane 3, job p3-ot-l3-disc-c, probe d6 (INTENT-001 and
 * BACKUP-001). No backend.
 * INTENT: the sender is the control package's exported IntentSenderActivity (installed by the job's fixture build). For each
 * target: clear logcat, `am start` the sender, then poll `logcat -d -s P3FIX:V` (up to 6 s, 500 ms steps, no taps) for the
 * outcome line; save the raw logcat slice per probe; record the ActivityTaskManager START and BroadcastQueue lines for the
 * sender and the target; grade with the export denials and with the effects (dumpsys alarm and notification deltas).
 * Positive control: left open (it needs the stored token; not read here).
 * BACKUP: the manifest's backup attributes and both rule files are read by resource id (the release APK has obfuscated paths);
 * the control is backed up with bmgr after `bmgr enable true` (restored in after) and must be in the dataset; OpenTodo absent.
 */

const FIXTURE_DIR = join(process.cwd(), ".cache", "fixture-apks");
const CONTROL = FIXTURE_PACKAGES.control;
const SENDER = `${CONTROL}/com.p3fixture.IntentSenderActivity`;
const CONTROL_ACTIVITY = `${CONTROL}/com.p3fixture.BackupControlActivity`;
const MESSAGE = "org.unifiedpush.android.connector.MESSAGE";
const EVIDENCE = join(DISC_DIR, "intent");

const TARGETS = [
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
] as const;

let startState: BmgrEnabled | undefined;
let controlInstalled = false;

async function effects(): Promise<{ alarms: number; notifications: number; alarmActivity: number }> {
  const num = async (cmd: string): Promise<number> => Number((await shell(`${cmd}; true`)).trim() || "0");
  return {
    alarms: await num(`dumpsys alarm | grep -c "${PKG}"`),
    notifications: await num(`dumpsys notification --noredact | grep -c "${PKG}"`),
    alarmActivity: await num(`dumpsys activity activities | grep -c "${PKG}.AlarmActivity"`),
  };
}

/** Polls the sender's own tag for its outcome line for this target, up to 6 s in 500 ms steps. No taps. */
async function pollOutcome(cls: string): Promise<{ outcome: SenderOutcome | undefined; polls: number }> {
  let polls = 0;
  while (polls < 12) {
    polls += 1;
    const text = await shell("logcat -d -s P3FIX:V 2>/dev/null; true");
    const mine = parseSenderOutcomes(text).filter((o) => o.target === cls);
    if (mine.length > 0) return { outcome: mine[mine.length - 1], polls };
    await sleep(500);
  }
  return { outcome: undefined, polls };
}

/** Installs the control (the sender's package) from its manifest entry. Shared by every probe in this file. */
async function installControl(): Promise<void> {
  const manifest = parseFixtureManifest(readFileSync(join(FIXTURE_DIR, "manifest.json"), "utf8"));
  const entry = manifest.find((e) => e.packageName === CONTROL);
  if (entry === undefined) throw new Error("the control package is not in the fixture manifest (harness)");
  const apk = fixtureApkPath(FIXTURE_DIR, entry);
  if (createHash("sha256").update(readFileSync(apk)).digest("hex") !== entry.sha256) {
    throw new Error("the control APK does not match its manifest entry (harness)");
  }
  await installFixtureApk(apk);
  controlInstalled = true;
  discLine("d6 control installed", `${String(entry.size)} bytes from its manifest entry`);
}

/**
 * Preflight: the control package and its sender must be installed and the sender must resolve. A missing package logs nothing
 * and makes START fail with -92 (START_CLASS_NOT_FOUND), so this throws a labelled HARNESS ERROR instead of a probe result.
 */
async function preflight(): Promise<void> {
  mkdirSync(EVIDENCE, { recursive: true });
  const path = (await shell(`pm path ${CONTROL} 2>&1; true`)).trim();
  const resolve = (
    await shell(`cmd package resolve-activity --brief -c android.intent.category.DEFAULT -n ${SENDER} 2>&1; true`)
  ).trim();
  const dump = (await shell(`dumpsys package ${CONTROL} | grep -i -A3 IntentSender; true`)).trim();
  writeFileSync(
    join(EVIDENCE, "preflight.txt"),
    `pm path:\n${path}\n\nresolve-activity:\n${resolve}\n\ndumpsys package:\n${dump}\n`,
    "utf8",
  );
  const installed = path.startsWith("package:");
  const resolved = resolve.includes("IntentSenderActivity");
  discLine("d6 preflight package installed", String(installed));
  discLine("d6 preflight sender resolves", String(resolved));
  if (!installed || !resolved) {
    throw new Error(
      "HARNESS ERROR: the control package or its sender activity is missing (see disc/intent/preflight.txt)",
    );
  }
}

async function probeIntents(): Promise<void> {
  mkdirSync(EVIDENCE, { recursive: true });
  discLine("d6 shell id", (await shell("id; true")).trim());
  discLine("d6 packages", (await shell(`pm list packages | grep -E "p3probe|opentodo"; true`)).trim());
  discLine(
    "d6 resolve-activity (sender)",
    (await shell(`cmd package resolve-activity --brief -n ${SENDER} 2>&1; true`)).trim().slice(0, 300),
  );
  const controlApk = join(FIXTURE_DIR, `${CONTROL}.apk`);
  const controlTree = aapt2(["dump", "xmltree", "--file", "AndroidManifest.xml", controlApk]);
  writeFileSync(join(EVIDENCE, "control-manifest-xmltree.txt"), controlTree, "utf8");
  discLine("d6 control manifest declares IntentSenderActivity", String(controlTree.includes("IntentSenderActivity")));
  discLine(
    "d6 control manifest sender exported",
    String(/IntentSenderActivity[\s\S]{0,400}exported\([^)]*\)=true/.test(controlTree)),
  );
  const dumped = await shell(`pm dump ${CONTROL} | grep -i -A4 IntentSender; true`);
  discLine(
    "d6 control package dump, IntentSender lines",
    String(
      dumped
        .trim()
        .split(/\r?\n/)
        .filter((l) => l.length > 0).length,
    ),
  );
  writeFileSync(join(EVIDENCE, "package-dump.txt"), dumped, "utf8");

  for (const t of TARGETS) {
    const before = await effects();
    await clearLogcat();
    const extras = [
      `--es p3.kind ${t.kind}`,
      `--es p3.package ${PKG}`,
      `--es p3.class ${t.cls}`,
      ...(t.action === "" ? [] : [`--es p3.action ${t.action}`]),
      ...(t.token ? ["--es p3.key token", "--es p3.value probe-wrong-token"] : []),
    ];
    const started = (await shell(`am start -W -n ${SENDER} ${extras.join(" ")} 2>&1; true`)).trim();
    discLine(`d6 ${t.label} am start`, started.split(/\r?\n/).slice(0, 3).join(" | ").slice(0, 300));
    if (!started.includes("Status: ok")) {
      discLine(`d6 ${t.label} HARNESS ERROR`, "am start did not report Status: ok; no probe result recorded");
      continue;
    }
    const { outcome, polls } = await pollOutcome(t.cls);
    const raw = await dumpLogcat();
    const rawText = raw.toString("utf8");
    writeFileSync(join(EVIDENCE, `${t.label}-logcat.txt`), rawText, "utf8");
    discLine(`d6 ${t.label} outcome polls (500 ms steps)`, String(polls));
    discLine(`d6 ${t.label} sender outcome`, JSON.stringify(outcome ?? null));
    discLine(`d6 ${t.label} sender uid recorded`, String(outcome?.uid ?? "none"));
    const senderStart = rawText
      .split(/\r?\n/)
      .filter((l) => l.includes(CONTROL) && /ActivityTaskManager|ActivityManager/.test(l));
    discLine(`d6 ${t.label} START lines for the sender`, String(senderStart.length));
    // START result codes of the sender ('result code=N' in ActivityTaskManager). Any code other than 0 is a harness error.
    const startCodes = senderStart
      .map((l) => /result code=(-?\d+)/.exec(l)?.[1])
      .filter((c): c is string => c !== undefined);
    discLine(`d6 ${t.label} START result codes for the sender`, JSON.stringify(startCodes));
    const harnessError = startCodes.some((c) => c !== "0");
    const targetLines = dispatchLines(rawText, t.cls.split(".").pop() ?? t.cls);
    discLine(`d6 ${t.label} dispatch lines for the target`, JSON.stringify(targetLines.slice(0, 5)).slice(0, 400));
    const denied = denialLines(rawText, t.cls.split(".").pop() ?? t.cls);
    discLine(`d6 ${t.label} denial lines for the target`, JSON.stringify(denied.slice(0, 3)).slice(0, 400));
    const fatalControl = (
      rawText.match(new RegExp(`FATAL EXCEPTION[^\\n]*\\n[^\\n]*Process: ${CONTROL.replace(/\./g, "\\.")}`, "g")) ?? []
    ).length;
    discLine(`d6 ${t.label} fatal in the control package`, String(fatalControl));
    const after = await effects();
    const delta = {
      alarms: after.alarms - before.alarms,
      notifications: after.notifications - before.notifications,
      alarmActivity: after.alarmActivity - before.alarmActivity,
    };
    const effectSeen = delta.alarms > 0 || delta.notifications > 0 || delta.alarmActivity > 0;
    const crash = await crashCount();
    discLine(`d6 ${t.label} effects delta`, JSON.stringify(delta));
    discLine(`d6 ${t.label} OpenTodo crashes in the window`, JSON.stringify(crash));
    if (harnessError) {
      discLine(
        `d6 ${t.label} verdict`,
        "HARNESS ERROR: the sender did not start (START result code not 0); not graded",
      );
    } else {
      discLine(`d6 ${t.label} verdict`, refusalVerdict(outcome, effectSeen, denied.length > 0));
    }
  }
}

async function probeBackup(): Promise<void> {
  mkdirSync(EVIDENCE, { recursive: true });

  const otAsset = (
    JSON.parse(readFileSync(join(process.cwd(), "apps", "pins.json"), "utf8")) as {
      apps: { opentodo: { assetName: string } };
    }
  ).apps.opentodo.assetName;
  const otApk = join(process.cwd(), ".cache", "apks", otAsset);
  const tree = aapt2(["dump", "xmltree", "--file", "AndroidManifest.xml", otApk]);
  writeFileSync(join(EVIDENCE, "opentodo-manifest-xmltree.txt"), tree, "utf8");
  const resources = aapt2(["dump", "resources", otApk]);
  discLine("d6 allowBackup", String(manifestLiteral(tree, "allowBackup")));
  const rulesRef = manifestResourceRef(tree, "dataExtractionRules");
  const fullRef = manifestResourceRef(tree, "fullBackupContent");
  discLine("d6 dataExtractionRules resource id", String(rulesRef));
  discLine("d6 fullBackupContent resource id", String(fullRef));
  const rulesPath = rulesRef === undefined ? undefined : resourceFile(resources, rulesRef);
  discLine("d6 dataExtractionRules file", String(rulesPath));
  if (rulesPath !== undefined) {
    const rulesTree = aapt2(["dump", "xmltree", "--file", rulesPath, otApk]);
    writeFileSync(join(EVIDENCE, "opentodo-data-extraction-rules.txt"), rulesTree, "utf8");
    const excludes = parseExcludes(rulesTree);
    discLine("d6 dataExtractionRules excludes", JSON.stringify(excludes));
    discLine(
      "d6 dataExtractionRules cover root, sharedpref, database, file in both sections",
      String(coversRequiredDomains(excludes)),
    );
  }
  const fullPath = fullRef === undefined ? undefined : resourceFile(resources, fullRef);
  discLine("d6 fullBackupContent file", String(fullPath));
  if (fullPath !== undefined && fullPath !== rulesPath) {
    const fullTree = aapt2(["dump", "xmltree", "--file", fullPath, otApk]);
    writeFileSync(join(EVIDENCE, "opentodo-full-backup-content.txt"), fullTree, "utf8");
    discLine("d6 fullBackupContent excludes", JSON.stringify(parseExcludes(fullTree)));
  }

  startState = await bmgrEnabled();
  discLine("d6 bmgr at start", startState);
  if (startState === "unknown") throw new Error("the backup manager state could not be read (harness)");
  if (startState === "disabled") await bmgrEnable(true);
  discLine("d6 bmgr now", await bmgrEnabled());

  await shell(`am start -n ${CONTROL_ACTIVITY} 2>&1; true`);
  await sleep(4000);
  const control = await bmgrBackupNow(CONTROL);
  const ot = await bmgrBackupNow(PKG);
  discLine("d6 backupnow control", JSON.stringify(control));
  discLine("d6 backupnow OpenTodo", JSON.stringify(ot));
  const listing = await listDataset();
  discLine("d6 dataset presence control", JSON.stringify(parseDatasetListing(listing, CONTROL)));
  discLine("d6 dataset presence OpenTodo", JSON.stringify(parseDatasetListing(listing, PKG)));
  const ever = parseEverBackedUp(await dumpsysBackup());
  discLine("d6 ever backed up (control, OpenTodo)", JSON.stringify([ever.includes(CONTROL), ever.includes(PKG)]));
}

describe("DISC d6 INTENT-001 and BACKUP-001", () => {
  it("INTENT-001: the fixture sender against the four OpenTodo components", async () => {
    await probeIntents();
  });

  it("BACKUP-001: bmgr local transport with the control, and the OpenTodo rules", async () => {
    await probeBackup();
  });

  before(async () => {
    await installControl();
    await preflight();
  });

  after(async () => {
    if (startState === "enabled" || startState === "disabled") {
      await bmgrEnable(startState === "enabled");
      discLine("d6 bmgr restored", `start ${startState}, now ${await bmgrEnabled()}`);
    }
    if (controlInstalled) await adb(["uninstall", CONTROL]).catch(() => undefined);
  });
});
