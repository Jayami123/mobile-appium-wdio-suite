import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import {
  FIXTURE_PACKAGES,
  fixtureApkPath,
  installFixtureApk,
  parseFixtureManifest,
} from "../../../../src/fixtures/fixture-app.js";
import { aapt2 } from "../../../../src/mobile/artefact/aapt.js";
import { backupHardeningGap, parseManifestBackupRules } from "../../../../src/mobile/artefact/manifest-backup.js";
import { dumpManifest } from "../../../../src/mobile/bitwarden/manifest.js";
import { readAppIdentity } from "../../../../src/mobile/pins.js";
import {
  type BmgrEnabled,
  bmgrBackupNow,
  bmgrEnable,
  bmgrEnabled,
  classifyBackupCase,
  dumpsysBackup,
  listDataset,
  parseDatasetListing,
  parseEverBackedUp,
} from "../../../../src/oracles/backup.js";
import { adb, shell } from "../../../../src/oracles/adb.js";
import { apkPath } from "../../support.js";
import { noter, pause, runDir, saveDump } from "../support.js";

/**
 * TEMPORARY DISCOVERY, job p3-bw-l3-disc-e (suite bw-l3-disc-e). Record only, never counted. No Vaultwarden: no login.
 * Groundwork for P3-BW-BACKUP-001 (plan D9). Static: the merged manifest and both rule files from the pinned APK. Dynamic:
 * the backup manager is turned on (its start state is read first and restored in `after`, even when a step fails), the
 * fixture control (allowBackup true, a sentinel file) is backed up, then Bitwarden, through the local transport.
 * Same classification as the Artefact lane 3 spec (tests/lane-artefact/lane3/backup.spec.ts), which this probe copies.
 */

const caseId = "P3-BW-BACKUP-001";
const dir = runDir("d6-backup");
const note = noter(dir);
const FIXTURE_DIR = join(process.cwd(), ".cache", "fixture-apks");
const bitwarden = readAppIdentity(process.cwd(), "bitwarden").appPackage;
const control = FIXTURE_PACKAGES.control;
const CONTROL_ACTIVITY = "com.p3fixture.BackupControlActivity";

void describe(`${caseId} discovery d6: backup rules and the local transport (record only)`, () => {
  let startState: BmgrEnabled | undefined;
  let controlInstalled = false;

  after(async () => {
    try {
      if (startState === "enabled" || startState === "disabled") {
        await bmgrEnable(startState === "enabled");
        const end = await bmgrEnabled();
        note(`restore: bmgr start state ${startState}, now ${end}`);
      } else {
        note("restore: the start state was not read, so the manager was not changed");
      }
    } finally {
      if (controlInstalled) await adb(["uninstall", control]).catch(() => undefined);
    }
  });

  void it("static: the merged manifest and both rule files, as xmltree text, with the hardening reading", async () => {
    const tree = await dumpManifest(apkPath());
    saveDump(dir, "manifest-xmltree.txt", tree, []);
    const rules = parseManifestBackupRules(tree);
    const gap = backupHardeningGap(rules);
    note(
      `manifest: targetSdk ${String(rules.targetSdk)}, ${gap.gap ? "hardening gap reading applies" : "hardening gap does not apply"}; ${gap.reasons.join("; ")}`,
    );
    for (const file of ["res/xml/data_extraction_rules.xml", "res/xml/backup_rules.xml"]) {
      const text = aapt2(["dump", "xmltree", "--file", file, apkPath()]);
      saveDump(dir, `${file.replace(/[/.]/g, "-")}.txt`, text, []);
      const excludes = (text.match(/E: exclude/g) ?? []).length;
      note(`${file}: exclude elements ${String(excludes)} (the file itself is in the folder)`);
    }
  });

  void it("dynamic: the control and Bitwarden through bmgr backupnow, with the local transport listing", async () => {
    const entry = parseFixtureManifest(readFileSync(join(FIXTURE_DIR, "manifest.json"), "utf8")).find(
      (e) => e.packageName === control,
    );
    if (entry === undefined) throw new Error("fixture manifest has no control (harness)");
    const apk = fixtureApkPath(FIXTURE_DIR, entry);
    const digest = createHash("sha256").update(readFileSync(apk)).digest("hex");
    if (digest !== entry.sha256) throw new Error("the control APK does not match its manifest entry (harness)");
    await installFixtureApk(apk);
    controlInstalled = true;

    startState = await bmgrEnabled();
    note(`bmgr enabled at start: ${startState}`);
    if (startState === "unknown") throw new Error("the backup manager state could not be read (harness)");
    await bmgrEnable(true);
    const managerEnabled = await bmgrEnabled();
    note(`bmgr enabled after enable true: ${managerEnabled}`);

    await shell(`am start -n ${control}/${CONTROL_ACTIVITY}`);
    await pause(4_000);
    const sentinelFile = await shell(`test -f /data/data/${control}/files/sentinel.txt && echo yes; echo done`);
    note(`control sentinel file: ${sentinelFile.includes("yes") ? "present" : "absent"}`);

    const controlVerdict = await bmgrBackupNow(control);
    note(`backupnow control: ${JSON.stringify(controlVerdict)}`);
    const targetVerdict = await bmgrBackupNow(bitwarden);
    note(`backupnow Bitwarden: ${JSON.stringify(targetVerdict)}`);

    const listing = await listDataset();
    saveDump(dir, "dataset-listing.txt", listing, []);
    const dump = await dumpsysBackup();
    saveDump(dir, "dumpsys-backup.txt", dump, []);
    const everBacked = parseEverBackedUp(dump);
    const observation = {
      managerEnabled,
      control: parseDatasetListing(listing, control),
      controlEverBackedUp: everBacked.includes(control),
      target: parseDatasetListing(listing, bitwarden),
      targetEverBackedUp: everBacked.includes(bitwarden),
    };
    note(`classification: ${JSON.stringify(classifyBackupCase(observation))}`);
  });
});
