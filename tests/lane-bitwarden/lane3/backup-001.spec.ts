import { strict as assert } from "node:assert";
import { FIXTURE_PACKAGES } from "../../../src/fixtures/fixture-app.js";
import { aapt2 } from "../../../src/mobile/artefact/aapt.js";
import {
  manifestResourceRef,
  parseExcludes,
  resourceFile,
  sectionCoverage,
} from "../../../src/mobile/bitwarden/backup-rules.js";
import { dumpManifest } from "../../../src/mobile/bitwarden/manifest.js";
import { readAppIdentity } from "../../../src/mobile/pins.js";
import { adb, shell } from "../../../src/oracles/adb.js";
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
} from "../../../src/oracles/backup.js";
import { installFixtures } from "./autofill-common.js";
import { noter, pause, runDir, saveDump } from "./support.js";
import { apkPath } from "../support.js";

/**
 * P3-BW-BACKUP-001: backup rules exclude everything, proved with a positive control (lane 3, promoted from discovery job e).
 * Regression guard, expected protected. Oracle, as in the case list:
 *   - static: the rule files, read from the pinned APK through its own resource references (the release APK obfuscates the
 *     file names, so they are resolved, not named), exclude all nine domains with path "." for cloud-backup AND for
 *     device-transfer (data_extraction_rules), and all nine for full-backup-content (backup_rules);
 *   - dynamic: with the local transport, the positive control (allowBackup=true, a sentinel file) is in the dataset and
 *     Bitwarden is not, and `bmgr backupnow` for Bitwarden says "Backup is not allowed". `adb backup` is not used.
 * The backup manager's start state is read first and restored in an always-run hook, which throws if it cannot restore.
 */

const caseId = "P3-BW-BACKUP-001";
const dir = runDir("backup-001");
const note = noter(dir);
const bitwarden = readAppIdentity(process.cwd(), "bitwarden").appPackage;
const control = FIXTURE_PACKAGES.control;
const CONTROL_ACTIVITY = "com.p3fixture.BackupControlActivity";
const NOT_ALLOWED = "Backup is not allowed";
let startState: BmgrEnabled | undefined;

void describe(`${caseId} backup rules exclude every domain, with a positive control (regression guard)`, () => {
  before(async () => {
    await installFixtures([control]);
  });

  after(async () => {
    // Always runs. The manager returns to its start state, and a mismatch is a failure, not a note.
    try {
      if (startState === "enabled" || startState === "disabled") {
        await bmgrEnable(startState === "enabled");
        const end = await bmgrEnabled();
        note(`restore: bmgr start state ${startState}, now ${end}`);
        assert.equal(end, startState, "the backup manager did not return to its start state");
      } else {
        note("restore: the start state was not read, so the manager was not changed");
      }
    } finally {
      await adb(["uninstall", control]).catch(() => undefined);
    }
  });

  void it(`${caseId} static: both rule files exclude all nine domains for every section, read from the APK`, async () => {
    const apk = apkPath();
    const tree = await dumpManifest(apk);
    saveDump(dir, "manifest-xmltree.txt", tree, []);
    const dataId = manifestResourceRef(tree, "dataExtractionRules");
    const fullId = manifestResourceRef(tree, "fullBackupContent");
    assert.ok(dataId !== undefined, "the manifest has no dataExtractionRules reference (harness or a finding)");
    assert.ok(fullId !== undefined, "the manifest has no fullBackupContent reference (harness or a finding)");

    const resources = aapt2(["dump", "resources", apk]);
    saveDump(dir, "resources.txt", resources, []);
    const dataFile = resourceFile(resources, dataId);
    const fullFile = resourceFile(resources, fullId);
    assert.ok(dataFile !== undefined, `no file for ${dataId} in the resource table (harness)`);
    assert.ok(fullFile !== undefined, `no file for ${fullId} in the resource table (harness)`);
    note(
      `rule files resolved from the resource table: data-extraction ${dataId} -> ${dataFile}, full-backup ${fullId} -> ${fullFile}`,
    );

    const dataTree = aapt2(["dump", "xmltree", "--file", dataFile, apk]);
    const fullTree = aapt2(["dump", "xmltree", "--file", fullFile, apk]);
    saveDump(dir, "data-extraction-rules.xmltree.txt", dataTree, []);
    saveDump(dir, "backup-rules.xmltree.txt", fullTree, []);
    const dataExcludes = parseExcludes(dataTree);
    const fullExcludes = parseExcludes(fullTree);
    note(`excludes: data-extraction ${String(dataExcludes.length)}, full-backup ${String(fullExcludes.length)}`);

    for (const section of ["cloud-backup", "device-transfer"]) {
      const coverage = sectionCoverage(dataExcludes, section);
      assert.equal(
        coverage.covered,
        true,
        `${section} does not exclude every domain; missing: ${coverage.missing.join(", ") || "none"}`,
      );
    }
    const full = sectionCoverage(fullExcludes, "full-backup-content");
    assert.equal(
      full.covered,
      true,
      `full-backup-content does not exclude every domain; missing: ${full.missing.join(", ") || "none"}`,
    );
  });

  void it(`${caseId} dynamic: the control is in the local transport, Bitwarden is not, and its backupnow is refused`, async () => {
    startState = await bmgrEnabled();
    note(`bmgr enabled at start: ${startState}`);
    assert.notEqual(startState, "unknown", "the backup manager state could not be read (harness)");
    await bmgrEnable(true);
    const managerEnabled = await bmgrEnabled();
    note(`bmgr enabled after enable true: ${managerEnabled}`);

    await shell(`am start -n ${control}/${CONTROL_ACTIVITY}`);
    await pause(4_000);
    const sentinel = await shell(`test -f /data/data/${control}/files/sentinel.txt && echo yes; echo done`);
    assert.ok(sentinel.includes("yes"), "the positive control did not write its sentinel (harness)");

    const controlVerdict = await bmgrBackupNow(control);
    assert.equal(controlVerdict.kind, "success", "the positive control's backup did not succeed (harness)");
    const targetVerdict = await bmgrBackupNow(bitwarden);
    note(`backupnow Bitwarden: ${JSON.stringify(targetVerdict)}`);

    const listing = await listDataset();
    saveDump(dir, "dataset-listing.txt", listing, []);
    const dump = await dumpsysBackup();
    saveDump(dir, "dumpsys-backup.txt", dump, []);
    const everBacked = parseEverBackedUp(dump);
    const result = classifyBackupCase({
      managerEnabled,
      control: parseDatasetListing(listing, control),
      controlEverBackedUp: everBacked.includes(control),
      target: parseDatasetListing(listing, bitwarden),
      targetEverBackedUp: everBacked.includes(bitwarden),
    });
    note(`classification: ${JSON.stringify(result)}`);
    assert.deepEqual(
      result,
      { kind: "not-backed-up", control: "present" },
      "the control must be in the dataset and Bitwarden must not",
    );
    if (targetVerdict.kind !== "failed") throw new Error("Bitwarden's backupnow did not fail (the guard)");
    assert.equal(targetVerdict.result, NOT_ALLOWED, "Bitwarden's backupnow answer differs from the refusal text");
  });
});
