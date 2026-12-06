// TEMPORARY discovery, removed before the PR is marked ready.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { aapt2 } from "../../../../src/mobile/artefact/aapt.js";
import { readAppIdentity } from "../../../../src/mobile/pins.js";
import {
  FIXTURE_PACKAGES,
  fixtureApkPath,
  installFixtureApk,
  parseFixtureManifest,
} from "../../../../src/fixtures/fixture-app.js";
import {
  bmgrBackupNow,
  bmgrEnable,
  bmgrEnabled,
  classifyBackupCase,
  dumpsysBackup,
  listDataset,
  parseDatasetListing,
  parseEverBackedUp,
  type BmgrEnabled,
} from "../../../../src/oracles/backup.js";
import { adb, shell } from "../../../../src/oracles/adb.js";
import { APK_PATH } from "../../lane2/apk.js";
import { noter, pause, probeDir, saveText } from "./support.js";

/**
 * TEMPORARY discovery (P3-AF-BACKUP-001, phase A). Static: the merged manifest of the pinned APK, from `aapt2 dump xmltree`,
 * is saved and searched for the backup rules. Dynamic: the backup manager's start state is read first, then it is turned on,
 * the fixture control (com.p3probe.control, built by scripts/ci/build-fixture.sh) is launched once and backed up with
 * `bmgr backupnow`, Artefact is backed up the same way, and the local transport dataset is listed and classified. The
 * manager is restored to its start state in an `after` hook that runs even when a probe fails.
 */

const caseId = "P3-AF-BACKUP-DISC";
const FIXTURE_DIR = join(process.cwd(), ".cache", "fixture-apks");
const RULES = /(dataExtractionRules|fullBackupContent|allowBackup|targetSdkVersion|\bexported\b)/;
/** The fixture's own activity (fixture-app/src/com/p3fixture/BackupControlActivity.java), writes files/sentinel.txt on create. */
const CONTROL_ACTIVITY = "com.p3fixture.BackupControlActivity";

describe(`${caseId} discovery: backup rules and the bmgr probe (records only)`, () => {
  const dir = probeDir("disc-d3-backup");
  const note = noter(dir);
  const artefact = readAppIdentity(process.cwd(), "artefact").appPackage;
  const control = FIXTURE_PACKAGES.control;
  let startState: BmgrEnabled | undefined;
  let controlInstalled = false;

  after(async () => {
    if (startState === undefined) {
      note("d3: restore: the start state was not read, the manager was not changed by this probe");
    } else if (startState === "unknown") {
      note("d3: restore: the start state is unknown, the manager was not changed by this probe");
    } else {
      await bmgrEnable(startState === "enabled");
      const end = await bmgrEnabled();
      note(`d3: restore: start state ${startState}, now ${end}`);
      if (end !== startState) throw new Error(`d3: the backup manager did not return to ${startState} (harness)`);
    }
    if (controlInstalled) {
      await adb(["uninstall", control]).catch(() => undefined);
      note("d3: control uninstall attempted");
    }
  });

  void it("d3 backup: manifest rules, bmgr start state, backupnow for the control and Artefact, dataset classification", async () => {
    // Static half: no device needed.
    const tree = aapt2(["dump", "xmltree", "--file", "AndroidManifest.xml", APK_PATH()]);
    saveText(dir, "manifest-xmltree.txt", tree);
    const hits = tree.split(/\r?\n/).filter((line) => RULES.test(line));
    note(`d3: manifest lines naming backup or export rules: ${String(hits.length)}`);
    for (const line of hits.slice(0, 40)) note(`d3: manifest ${line.trim()}`);
    note(`d3: dataExtractionRules present: ${String(tree.includes("dataExtractionRules"))}`);
    note(`d3: fullBackupContent present: ${String(tree.includes("fullBackupContent"))}`);

    // The fixture control, checked against its manifest before it is installed.
    const manifest = readFileSync(join(FIXTURE_DIR, "manifest.json"), "utf8");
    const entry = parseFixtureManifest(manifest).find((e) => e.packageName === control);
    if (entry === undefined) throw new Error("d3: the control package is not in the fixture manifest (harness)");
    const apk = fixtureApkPath(FIXTURE_DIR, entry);
    const digest = createHash("sha256").update(readFileSync(apk)).digest("hex");
    if (digest !== entry.sha256) throw new Error("d3: the control APK does not match its manifest (harness)");
    await installFixtureApk(apk);
    controlInstalled = true;
    note(`d3: installed the control from its manifest entry, ${String(entry.size)} bytes`);

    // Dynamic half. The start state is read before anything is changed.
    startState = await bmgrEnabled();
    note(`d3: bmgr enabled at start: ${startState}`);
    await bmgrEnable(true);
    const on = await bmgrEnabled();
    note(`d3: bmgr enabled after enable true: ${on}`);

    await shell(`am start -n ${control}/${CONTROL_ACTIVITY}`);
    await pause(4_000);
    note(
      `d3: control sentinel present: ${String((await shell(`test -f /data/data/${control}/files/sentinel.txt && echo yes; echo done`)).includes("yes"))}`,
    );

    const controlVerdict = await bmgrBackupNow(control);
    note(`d3: backupnow control ${JSON.stringify(controlVerdict)}`);
    const targetVerdict = await bmgrBackupNow(artefact);
    note(`d3: backupnow Artefact ${JSON.stringify(targetVerdict)}`);

    const listing = await listDataset();
    saveText(dir, "dataset-listing.txt", listing);
    const dump = await dumpsysBackup();
    saveText(dir, "dumpsys-backup.txt", dump);
    const everBacked = parseEverBackedUp(dump);
    const observation = {
      managerEnabled: on,
      control: parseDatasetListing(listing, control),
      controlEverBackedUp: everBacked.includes(control),
      target: parseDatasetListing(listing, artefact),
      targetEverBackedUp: everBacked.includes(artefact),
    };
    const result = classifyBackupCase(observation);
    saveText(dir, "classification.json", `${JSON.stringify({ observation, result }, null, 2)}\n`);
    note(`d3: classification ${JSON.stringify(result)}`);
  });
});
