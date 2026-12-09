import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { strict as assert } from "node:assert";
import { aapt2 } from "../../../src/mobile/artefact/aapt.js";
import { shellQuote } from "../../../src/mobile/opentodo/data-scan.js";
import {
  coversRequiredDomains,
  manifestLiteral,
  manifestResourceRef,
  parseExcludes,
  resourceFile,
} from "../../../src/mobile/opentodo/backup-rules.js";
import { CONTROL, installControl, PKG, uninstallControl } from "../../../src/mobile/opentodo/intent-sender.js";
import { shell } from "../../../src/oracles/adb.js";
import {
  bmgrBackupNow,
  bmgrEnable,
  bmgrEnabled,
  type BmgrEnabled,
  dumpsysBackup,
  listDataset,
  parseDatasetListing,
  parseEverBackedUp,
} from "../../../src/oracles/backup.js";
import { sleep } from "../../../src/mobile/opentodo/kit.js";

/**
 * P3-OT-BACKUP-001 (case list section 6): backup and device-transfer rules exclude the app's data.
 * STATIC (from the pinned APK, read by resource id: the release APK has obfuscated resource paths):
 *  - allowBackup is false;
 *  - the data extraction rules, when present, exclude root, sharedpref, database and file in cloud-backup AND device-transfer;
 *  - fullBackupContent is either a literal false (no file) or a rules file;
 *  - the app's dex does not reference device-protected storage (count recorded as an observation: library code may match).
 * DYNAMIC (bmgr local transport): the control (allowBackup true, fixture) is backed up into _full; OpenTodo's backupnow is refused
 * and OpenTodo is absent from the dataset. The manager is put back to its start state in an always-run hook.
 */
const EVIDENCE = join(process.cwd(), "artifacts", "opentodo", "backup-001");
const REQUIRED = ["root", "sharedpref", "database", "file"];

let startState: BmgrEnabled | undefined;
let otApk = "";
let tree = "";
let resources = "";

before(async () => {
  mkdirSync(EVIDENCE, { recursive: true });
  const asset = (
    JSON.parse(readFileSync(join(process.cwd(), "apps", "pins.json"), "utf8")) as {
      apps: { opentodo: { assetName: string } };
    }
  ).apps.opentodo.assetName;
  otApk = join(process.cwd(), ".cache", "apks", asset);
  tree = aapt2(["dump", "xmltree", "--file", "AndroidManifest.xml", otApk]);
  writeFileSync(join(EVIDENCE, "opentodo-manifest-xmltree.txt"), tree, "utf8");
  resources = aapt2(["dump", "resources", otApk]);
  const rulesRef = manifestResourceRef(tree, "dataExtractionRules") ?? "";
  // The raw lines around the rules id, saved so the file lookup can be checked by a reader.
  const lines = resources.split(/\r?\n/);
  const at = lines.findIndex((l) => rulesRef !== "" && new RegExp(`\\b${rulesRef.toLowerCase()}\\b`, "i").test(l));
  writeFileSync(
    join(EVIDENCE, "resources-around-rules-id.txt"),
    at < 0
      ? `id ${rulesRef} not found in the resource dump\n`
      : `${lines.slice(Math.max(0, at - 3), at + 9).join("\n")}\n`,
    "utf8",
  );
  await installControl();
});

after(async () => {
  if (startState === "enabled" || startState === "disabled") {
    await bmgrEnable(startState === "enabled");
    assert.equal(await bmgrEnabled(), startState, "the backup manager did not return to its start state (harness)");
  }
  await uninstallControl();
});

describe("P3-OT-BACKUP-001 backup and device-transfer rules", () => {
  it("manifest: allowBackup is false", () => {
    assert.equal(manifestLiteral(tree, "allowBackup"), "false");
  });

  it("rules: the data extraction rules exclude the four domains in both sections", () => {
    const ref = manifestResourceRef(tree, "dataExtractionRules");
    assert.ok(ref !== undefined, "the manifest names no dataExtractionRules resource");
    const path = resourceFile(resources, ref);
    assert.ok(
      path !== undefined,
      `the resource ${ref} has no file in the resource dump (see resources-around-rules-id.txt)`,
    );
    const rulesTree = aapt2(["dump", "xmltree", "--file", path, otApk]);
    writeFileSync(join(EVIDENCE, "opentodo-data-extraction-rules.txt"), rulesTree, "utf8");
    const excludes = parseExcludes(rulesTree);
    writeFileSync(join(EVIDENCE, "excludes.json"), `${JSON.stringify(excludes, null, 2)}\n`, "utf8");
    assert.ok(coversRequiredDomains(excludes), `the rules do not cover ${REQUIRED.join(", ")} in both sections`);
  });

  it("fullBackupContent: a literal false (no rules file) or a rules file", () => {
    const literal = manifestLiteral(tree, "fullBackupContent");
    const ref = manifestResourceRef(tree, "fullBackupContent");
    writeFileSync(join(EVIDENCE, "full-backup-content.txt"), `literal=${String(literal)} ref=${String(ref)}\n`, "utf8");
    assert.ok(literal === "false" || ref !== undefined, "fullBackupContent is neither false nor a rules file");
  });

  it("observation: the dex references to device-protected or external storage (recorded, not asserted)", () => {
    const quoted = shellQuote(otApk);
    const out = execFileSync(
      "bash",
      [
        "-c",
        `unzip -p ${quoted} 'classes*.dex' | strings | grep -c -E 'getExternal|createDeviceProtectedStorageContext' || true`,
      ],
      { encoding: "utf8" },
    ).trim();
    writeFileSync(join(EVIDENCE, "external-storage-dex-count.txt"), `${out}\n`, "utf8");
    assert.ok(out !== "", "the dex count was not produced");
  });

  it("dynamic: the control is in the local transport, OpenTodo is refused and absent", async () => {
    startState = await bmgrEnabled();
    assert.notEqual(startState, "unknown", "the backup manager state could not be read (harness)");
    if (startState === "disabled") await bmgrEnable(true);
    assert.equal(await bmgrEnabled(), "enabled", "the backup manager is not enabled (harness)");
    await shell(`am start -n ${CONTROL}/com.p3fixture.BackupControlActivity 2>&1; true`);
    await sleep(4000);
    const control = await bmgrBackupNow(CONTROL);
    const ot = await bmgrBackupNow(PKG);
    writeFileSync(join(EVIDENCE, "backupnow.json"), `${JSON.stringify({ control, ot }, null, 2)}\n`, "utf8");
    assert.equal(control.kind, "success", "the positive control was not backed up (harness)");
    const listing = await listDataset();
    const controlPresent = parseDatasetListing(listing, CONTROL);
    const otPresent = parseDatasetListing(listing, PKG);
    writeFileSync(
      join(EVIDENCE, "dataset.json"),
      `${JSON.stringify({ controlPresent, otPresent }, null, 2)}\n`,
      "utf8",
    );
    assert.equal(controlPresent.full, true, "the control is not in the _full dataset (harness)");
    assert.equal(otPresent.full || otPresent.delta, false, "OpenTodo is in the backup dataset");
    assert.equal(ot.kind === "failed" || ot.kind === "not-reported", true, "OpenTodo's backupnow was not refused");
    const ever = parseEverBackedUp(await dumpsysBackup());
    assert.equal(ever.includes(PKG), false, "OpenTodo is listed as ever backed up");
  });
});
