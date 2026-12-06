import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  FIXTURE_PACKAGES,
  fixtureApkPath,
  installFixtureApk,
  parseFixtureManifest,
} from "../../../src/fixtures/fixture-app.js";
import { aapt2 } from "../../../src/mobile/artefact/aapt.js";
import { backupHardeningGap, parseManifestBackupRules } from "../../../src/mobile/artefact/manifest-backup.js";
import { readAppIdentity } from "../../../src/mobile/pins.js";
import { adb, shell } from "../../../src/oracles/adb.js";
import {
  type BackupCaseResult,
  bmgrBackupNow,
  bmgrEnable,
  bmgrEnabled,
  type BmgrEnabled,
  classifyBackupCase,
  dumpsysBackup,
  listDataset,
  parseDatasetListing,
  parseEverBackedUp,
} from "../../../src/oracles/backup.js";
import { APK_PATH } from "../lane2/apk.js";
import { noter, pause, runDir, saveText } from "./support.js";

/**
 * P3-AF-BACKUP-001: backup of the app's data through the local transport, plus the static rules of the manifest.
 *
 * Dynamic (PROTECTED when it holds): the backup manager is turned on (its start state is read first and restored in the
 * `after` hook, which runs even when a test fails), the fixture control (com.p3probe.control, built from fixture-app/ by
 * scripts/ci/build-fixture.sh and checked against its manifest entry) is launched once and backed up with `bmgr backupnow`,
 * then Artefact is backed up the same way. The control must be in the local transport dataset and in "Ever backed up",
 * or the case is inconclusive; Artefact must be absent from the dataset, and its backupnow result must say "Backup is not
 * allowed". Asserted.
 *
 * Static (an OBSERVATION, never asserted): the merged manifest has no dataExtractionRules and no fullBackupContent at
 * target API 31 or later, with allowBackup false (src/mobile/artefact/manifest-backup.ts). A hardening gap, finding
 * P3-AF-FIND-002. The static rule is also unit-tested without a device (npm run check).
 */

const caseId = "P3-AF-BACKUP-001";
const FIXTURE_DIR = join(process.cwd(), ".cache", "fixture-apks");
/** The fixture's own activity (fixture-app/src/com/p3fixture/BackupControlActivity.java), writes files/sentinel.txt on create. */
const CONTROL_ACTIVITY = "com.p3fixture.BackupControlActivity";
/** The result text Artefact's backupnow must give: the app's manifest forbids backup. */
const NOT_ALLOWED = "Backup is not allowed";

describe(`${caseId} backup: the control is backed up, Artefact is not, and the manager is restored`, () => {
  const dir = runDir("backup-001");
  const note = noter(dir);
  const artefact = readAppIdentity(process.cwd(), "artefact").appPackage;
  const control = FIXTURE_PACKAGES.control;
  let startState: BmgrEnabled | undefined;
  let controlInstalled = false;

  after(async () => {
    try {
      if (startState === "enabled" || startState === "disabled") {
        await bmgrEnable(startState === "enabled");
        const end = await bmgrEnabled();
        note(`restore: bmgr start state ${startState}, now ${end}`);
        assert.equal(end, startState, `the backup manager did not return to ${startState} (harness)`);
      } else {
        note(`restore: the start state was not read, so the manager was not changed`);
      }
    } finally {
      if (controlInstalled) {
        await adb(["uninstall", control]).catch(() => undefined);
        note("restore: control uninstall attempted");
      }
    }
  });

  void it(`${caseId} static: the merged manifest rules are recorded as an OBSERVATION (hardening, not asserted)`, () => {
    const tree = aapt2(["dump", "xmltree", "--file", "AndroidManifest.xml", APK_PATH()]);
    saveText(dir, "manifest-xmltree.txt", tree);
    const rules = parseManifestBackupRules(tree);
    const verdict = backupHardeningGap(rules);
    note(
      `${caseId} OBSERVATION (P3-AF-FIND-002, hardening gap, not asserted): ${verdict.gap ? "no dataExtractionRules and no fullBackupContent at API 31 or later with allowBackup false" : "the hardening gap does not apply"}; ${verdict.reasons.join("; ")}`,
    );
    assert.notEqual(rules.targetSdk, undefined, "the manifest dump has no targetSdkVersion (harness)");
  });

  void it(`${caseId} dynamic: the control is in the local transport, Artefact is not, backupnow says "${NOT_ALLOWED}"`, async () => {
    const entry = parseFixtureManifest(readFileSync(join(FIXTURE_DIR, "manifest.json"), "utf8")).find(
      (e) => e.packageName === control,
    );
    if (entry === undefined) throw new Error("the control package is not in the fixture manifest (harness)");
    const apk = fixtureApkPath(FIXTURE_DIR, entry);
    const digest = createHash("sha256").update(readFileSync(apk)).digest("hex");
    if (digest !== entry.sha256) throw new Error("the control APK does not match its manifest entry (harness)");
    await installFixtureApk(apk);
    controlInstalled = true;
    note(`installed the control from its manifest entry, ${String(entry.size)} bytes`);

    startState = await bmgrEnabled();
    note(`bmgr enabled at start: ${startState}`);
    if (startState === "unknown") throw new Error("the backup manager state could not be read (harness)");
    await bmgrEnable(true);
    const managerEnabled = await bmgrEnabled();
    note(`bmgr enabled after enable true: ${managerEnabled}`);

    await shell(`am start -n ${control}/${CONTROL_ACTIVITY}`);
    await pause(4_000);
    const sentinel = await shell(`test -f /data/data/${control}/files/sentinel.txt && echo yes; echo done`);
    assert.ok(sentinel.includes("yes"), "the control did not write its sentinel file (harness)");

    const controlVerdict = await bmgrBackupNow(control);
    note(`backupnow control ${JSON.stringify(controlVerdict)}`);
    assert.equal(controlVerdict.kind, "success", "the control backup did not succeed (positive control)");

    const targetVerdict = await bmgrBackupNow(artefact);
    note(`backupnow Artefact ${JSON.stringify(targetVerdict)}`);

    const listing = await listDataset();
    saveText(dir, "dataset-listing.txt", listing);
    const dump = await dumpsysBackup();
    saveText(dir, "dumpsys-backup.txt", dump);
    const everBacked = parseEverBackedUp(dump);
    const observation = {
      managerEnabled,
      control: parseDatasetListing(listing, control),
      controlEverBackedUp: everBacked.includes(control),
      target: parseDatasetListing(listing, artefact),
      targetEverBackedUp: everBacked.includes(artefact),
    };
    const result: BackupCaseResult = classifyBackupCase(observation);
    saveText(dir, "classification.json", `${JSON.stringify({ observation, result }, null, 2)}\n`);
    note(`classification ${JSON.stringify(result)}`);

    assert.deepEqual(
      result,
      { kind: "not-backed-up", control: "present" },
      `not PROTECTED: ${JSON.stringify(result)} (the control must be present and Artefact absent)`,
    );
    if (targetVerdict.kind !== "failed")
      throw new Error(`the Artefact backupnow result is not a failure: ${JSON.stringify(targetVerdict)}`);
    assert.equal(targetVerdict.result, NOT_ALLOWED, "the backupnow result text differs");
  });
});
