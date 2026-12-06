import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  classifyBackupCase,
  parseBackupNow,
  parseBmgrEnabled,
  parseDatasetListing,
  parseEverBackedUp,
  type BackupObservation,
} from "./backup.js";

// Excerpts from the probe run 47673265017 (job p3-x-fixture-probe, 04-backup.txt).
const BACKUP_NOW_FIXTURE = `Running incremental backup for 1 requested packages.
Package @pm@ with result: Success
Package com.p3probe.fixture with progress: 512/1024
Package com.p3probe.fixture with progress: 2048/1024
Package com.p3probe.fixture with result: Success
Backup finished with result: Success
`;

const BACKUP_NOW_SETTINGS = `Running incremental backup for 1 requested packages.
Package @pm@ with result: Success
Package com.android.settings with result: Success
Backup finished with result: Success
`;

const DATASET = `/data/data/com.android.localtransport
/data/data/com.android.localtransport/files
/data/data/com.android.localtransport/files/1
/data/data/com.android.localtransport/files/1/_full
/data/data/com.android.localtransport/files/1/_full/com.p3probe.fixture
/data/data/com.android.localtransport/files/1/_delta
/data/data/com.android.localtransport/files/1/_delta/@pm@
`;

const DUMPSYS = `Ancestral packages: none
Ever backed up: 1
    com.p3probe.fixture
Pending key/value backup: 14
    BackupRequest{pkg=android}
`;

const NONE: { full: boolean; delta: boolean } = { full: false, delta: false };

void describe("parseBmgrEnabled", () => {
  void it("reads enabled and disabled", () => {
    assert.equal(parseBmgrEnabled("Backup Manager currently enabled\n"), "enabled");
    assert.equal(parseBmgrEnabled("Backup Manager currently disabled\n"), "disabled");
  });
  void it("does not guess on other text", () => {
    assert.equal(parseBmgrEnabled("Backup Manager now enabled"), "unknown");
    assert.equal(parseBmgrEnabled(""), "unknown");
  });
});

void describe("parseBackupNow", () => {
  void it("is a success only when the package's own result line says Success", () => {
    assert.deepEqual(parseBackupNow(BACKUP_NOW_FIXTURE, "com.p3probe.fixture"), {
      kind: "success",
      packageName: "com.p3probe.fixture",
    });
    assert.equal(parseBackupNow(BACKUP_NOW_SETTINGS, "com.android.settings").kind, "success");
  });
  void it("reports a package that the run never named", () => {
    assert.deepEqual(parseBackupNow(BACKUP_NOW_SETTINGS, "com.other"), {
      kind: "not-reported",
      packageName: "com.other",
    });
  });
  void it("reports a failed result with its text", () => {
    const text = "Package com.x with result: Transport rejected package because it wasn't able to process it\n";
    assert.deepEqual(parseBackupNow(text, "com.x"), {
      kind: "failed",
      packageName: "com.x",
      result: "Transport rejected package because it wasn't able to process it",
    });
  });
  void it("calls unknown output unrecognised", () => {
    assert.deepEqual(parseBackupNow("Error: no such package\n", "com.x"), { kind: "unrecognised" });
  });
});

void describe("parseDatasetListing", () => {
  void it("finds the fixture in _full and not in _delta", () => {
    assert.deepEqual(parseDatasetListing(DATASET, "com.p3probe.fixture"), { full: true, delta: false });
  });
  void it("finds @pm@ in _delta", () => {
    assert.deepEqual(parseDatasetListing(DATASET, "@pm@"), { full: false, delta: true });
  });
  void it("does not match a prefix or a different segment", () => {
    assert.deepEqual(parseDatasetListing(DATASET, "com.p3probe"), NONE);
    assert.deepEqual(parseDatasetListing("/x/_full/com.p3probe.fixture.extra\n", "com.p3probe.fixture"), NONE);
  });
});

void describe("parseEverBackedUp", () => {
  void it("lists the indented packages and stops at the next heading", () => {
    assert.deepEqual(parseEverBackedUp(DUMPSYS), ["com.p3probe.fixture"]);
  });
  void it("is empty without the heading", () => {
    assert.deepEqual(parseEverBackedUp("Backup Manager is enabled\n"), []);
  });
});

void describe("classifyBackupCase", () => {
  const base: BackupObservation = {
    managerEnabled: "enabled",
    control: { full: true, delta: false },
    controlEverBackedUp: true,
    target: NONE,
    targetEverBackedUp: false,
  };
  void it("passes only with the positive control present", () => {
    assert.deepEqual(classifyBackupCase(base), { kind: "not-backed-up", control: "present" });
  });
  void it("is inconclusive when the control is missing from the dataset or the list", () => {
    assert.deepEqual(classifyBackupCase({ ...base, control: NONE }), {
      kind: "inconclusive",
      reason: "control-missing",
    });
    assert.deepEqual(classifyBackupCase({ ...base, controlEverBackedUp: false }), {
      kind: "inconclusive",
      reason: "control-missing",
    });
  });
  void it("is inconclusive when the backup manager is not enabled", () => {
    assert.deepEqual(classifyBackupCase({ ...base, managerEnabled: "disabled" }), {
      kind: "inconclusive",
      reason: "backup-manager-disabled",
    });
  });
  void it("reports where the target leaked", () => {
    assert.deepEqual(classifyBackupCase({ ...base, target: { full: true, delta: false }, targetEverBackedUp: true }), {
      kind: "leaked",
      where: ["_full", "ever-backed-up"],
    });
  });
});
