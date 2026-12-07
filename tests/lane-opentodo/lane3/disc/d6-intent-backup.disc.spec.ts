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
  type SenderOutcome,
} from "../../../../src/mobile/opentodo/intent-outcome.js";
import { sleep } from "../../../../src/mobile/opentodo/kit.js";
import { crashCount, PKG } from "../../lane2/helpers.js";
import { DISC_DIR, discLine } from "./support.js";

/**
 * TEMPORARY discovery (remove before the PR is marked ready). OpenTodo lane 3, job p3-ot-l3-disc-c, probes d6 (INTENT-001 and
 * BACKUP-001). No backend. The sender is the fixture's exported IntentSenderActivity in the control package
 * (fixture-app/src/com/p3fixture/IntentSenderActivity.java). It runs as its own uid, so the receivers' export checks apply to
 * the calls it makes. `am start` starts the sender (exported), the sender sends one configured intent, and its P3FIX outcome
 * line is read from logcat. Effects are read from dumpsys (alarm, notification, activity) and from the crash count.
 * The shell `id` is recorded first. The positive control (a correct token, read from the app's stored registration) is NOT run
 * here: reading that token needs a root step that is UNVERIFIED on this image.
 *
 * BACKUP: bmgr is read first and turned on only if off; the control writes its sentinel, `bmgr backupnow` runs for the control
 * and for OpenTodo, the dataset is listed and the backup record is read. The manager goes back to its start state in `after`.
 * The static rules are dumped with aapt2 from the pinned OpenTodo APK (the binary manifest and the extraction rules).
 */

const FIXTURE_DIR = join(process.cwd(), ".cache", "fixture-apks");
const CONTROL = FIXTURE_PACKAGES.control;
const SENDER = `${CONTROL}/com.p3fixture.IntentSenderActivity`;
const CONTROL_ACTIVITY = `${CONTROL}/com.p3fixture.BackupControlActivity`;
const MESSAGE = "org.unifiedpush.android.connector.MESSAGE";

const TARGETS = [
  {
    label: "PushReceiver (MESSAGE, wrong token)",
    kind: "broadcast",
    cls: `${PKG}.PushReceiver`,
    action: MESSAGE,
    token: true,
  },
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

/** Counts of the things an accepted intent would leave behind: alarms, notifications, the activity record. */
async function effects(): Promise<{ alarms: number; notifications: number; alarmActivity: number }> {
  const num = async (cmd: string): Promise<number> => Number((await shell(`${cmd}; true`)).trim() || "0");
  return {
    alarms: await num(`dumpsys alarm | grep -c "${PKG}"`),
    notifications: await num(`dumpsys notification --noredact | grep -c "${PKG}"`),
    alarmActivity: await num(`dumpsys activity activities | grep -c "${PKG}.AlarmActivity"`),
  };
}

async function sendThroughSender(t: (typeof TARGETS)[number]): Promise<SenderOutcome | undefined> {
  const args = [
    `--es p3.kind ${t.kind}`,
    `--es p3.package ${PKG}`,
    `--es p3.class ${t.cls}`,
    ...(t.action === "" ? [] : [`--es p3.action ${t.action}`]),
    ...(t.token ? ["--es p3.key token", "--es p3.value probe-wrong-token"] : []),
  ];
  await clearLogcat();
  const started = (await shell(`am start -W -n ${SENDER} ${args.join(" ")} 2>&1; true`)).trim().split(/\r?\n/)[0] ?? "";
  discLine(`d6 ${t.label} am start`, started.slice(0, 160));
  await sleep(3000);
  const log = (await dumpLogcat()).toString("utf8");
  const mine = parseSenderOutcomes(log).filter((o) => o.target === t.cls);
  return mine[mine.length - 1];
}

async function probeIntents(): Promise<void> {
  discLine("d6 shell id", (await shell("id; true")).trim());
  for (const t of TARGETS) {
    const before = await effects();
    const outcome = await sendThroughSender(t);
    const after = await effects();
    const crash = await crashCount();
    const delta = {
      alarms: after.alarms - before.alarms,
      notifications: after.notifications - before.notifications,
      alarmActivity: after.alarmActivity - before.alarmActivity,
    };
    const effectSeen = delta.alarms > 0 || delta.notifications > 0 || delta.alarmActivity > 0;
    discLine(`d6 ${t.label} sender outcome`, JSON.stringify(outcome ?? null));
    discLine(`d6 ${t.label} effects delta`, JSON.stringify(delta));
    discLine(`d6 ${t.label} crashes in the window`, JSON.stringify(crash));
    discLine(`d6 ${t.label} verdict (recorded, not graded)`, refusalVerdict(outcome, effectSeen));
  }
}

async function probeBackup(): Promise<void> {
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

  const otAsset = (
    JSON.parse(readFileSync(join(process.cwd(), "apps", "pins.json"), "utf8")) as {
      apps: { opentodo: { assetName: string } };
    }
  ).apps.opentodo.assetName;
  const otApk = join(process.cwd(), ".cache", "apks", otAsset);
  const tree = aapt2(["dump", "xmltree", "--file", "AndroidManifest.xml", otApk]);
  const rules = aapt2(["dump", "xmltree", "--file", "res/xml/data_extraction_rules.xml", otApk]);
  mkdirSync(DISC_DIR, { recursive: true });
  writeFileSync(join(DISC_DIR, "d6-opentodo-manifest.txt"), tree, "utf8");
  writeFileSync(join(DISC_DIR, "d6-opentodo-data-extraction-rules.txt"), rules, "utf8");
  discLine("d6 allowBackup line", (tree.match(/allowBackup[^\n]*/)?.[0] ?? "not found").trim().slice(0, 120));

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

  it("BACKUP-001: bmgr local transport with the control, and the OpenTodo manifest rules", async () => {
    await probeBackup();
  });

  after(async () => {
    if (startState === "enabled" || startState === "disabled") {
      await bmgrEnable(startState === "enabled");
      discLine("d6 bmgr restored", `start ${startState}, now ${await bmgrEnabled()}`);
    }
    if (controlInstalled) await adb(["uninstall", CONTROL]).catch(() => undefined);
  });
});
