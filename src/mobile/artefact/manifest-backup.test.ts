import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { backupHardeningGap, parseManifestBackupRules, RULES_API_LEVEL } from "./manifest-backup.js";

/**
 * Lines copied from the merged manifest of the pinned APK (v3.0.0-beta.11, `aapt2 dump xmltree --file AndroidManifest.xml`),
 * the discovery run's manifest-xmltree.txt, lines 1 to 2, 10 to 12 and 32 to 37. Nothing is re-typed except the spacing
 * that aapt2 prints.
 */
const REAL_EXCERPT = [
  "N: android=http://schemas.android.com/apk/res/android (line=2)",
  "  E: manifest (line=2)",
  "      E: uses-sdk (line=7)",
  "        A: http://schemas.android.com/apk/res/android:minSdkVersion(0x0101020c)=29",
  "        A: http://schemas.android.com/apk/res/android:targetSdkVersion(0x01010270)=37",
  "      E: application (line=38)",
  "        A: http://schemas.android.com/apk/res/android:theme(0x01010000)=@0x7f0f0009",
  "        A: http://schemas.android.com/apk/res/android:label(0x01010001)=@0x7f0e0003",
  "        A: http://schemas.android.com/apk/res/android:icon(0x01010002)=@0x7f0c0000",
  '        A: http://schemas.android.com/apk/res/android:name(0x01010003)="com.chethan616.clearpdf.ArtefactApplication" (Raw: "com.chethan616.clearpdf.ArtefactApplication")',
  "        A: http://schemas.android.com/apk/res/android:allowBackup(0x01010280)=false",
].join("\n");

/** The same excerpt with a dataExtractionRules line added to application. A synthetic variant, for the rule's other side. */
const WITH_RULES = REAL_EXCERPT.replace(
  "        A: http://schemas.android.com/apk/res/android:allowBackup(0x01010280)=false",
  "        A: http://schemas.android.com/apk/res/android:allowBackup(0x01010280)=false\n" +
    "        A: http://schemas.android.com/apk/res/android:dataExtractionRules(0x0101069e)=@0x7f110002",
);

void describe("parseManifestBackupRules (real excerpt of the pinned APK)", () => {
  void it("reads targetSdk 37 and allowBackup false from the attributes of uses-sdk and application", () => {
    const rules = parseManifestBackupRules(REAL_EXCERPT);
    assert.equal(rules.targetSdk, 37);
    assert.equal(rules.allowBackup, false);
  });

  void it("finds neither dataExtractionRules nor fullBackupContent", () => {
    const rules = parseManifestBackupRules(REAL_EXCERPT);
    assert.equal(rules.dataExtractionRules, false);
    assert.equal(rules.fullBackupContent, false);
  });

  void it("does not read minSdkVersion as the target", () => {
    const onlyMin = REAL_EXCERPT.replace("targetSdkVersion(0x01010270)=37", "x(0x00000000)=1");
    assert.equal(parseManifestBackupRules(onlyMin).targetSdk, undefined);
  });
});

void describe("parseManifestBackupRules (synthetic variants, not the pinned APK)", () => {
  void it("sees a dataExtractionRules attribute on application", () => {
    const rules = parseManifestBackupRules(WITH_RULES);
    assert.equal(rules.dataExtractionRules, true);
    assert.equal(rules.fullBackupContent, false);
  });

  void it("does not count an attribute of a child element as an application attribute", () => {
    const child = REAL_EXCERPT.replace(
      "      E: application (line=38)",
      "      E: application (line=38)\n        E: activity (line=51)\n          A: http://schemas.android.com/apk/res/android:fullBackupContent(0x01010280)=@xml/x",
    );
    assert.equal(parseManifestBackupRules(child).fullBackupContent, false);
  });

  void it("reads allowBackup true, and reads a missing allowBackup as undefined", () => {
    assert.equal(
      parseManifestBackupRules(REAL_EXCERPT.replace("allowBackup(0x01010280)=false", "allowBackup(0x01010280)=true"))
        .allowBackup,
      true,
    );
    assert.equal(
      parseManifestBackupRules(REAL_EXCERPT.replace("allowBackup(0x01010280)=false", "x(0x00000000)=1")).allowBackup,
      undefined,
    );
  });
});

void describe("backupHardeningGap", () => {
  void it("is a gap for the pinned APK: API 37, allowBackup false, no rules", () => {
    const verdict = backupHardeningGap(parseManifestBackupRules(REAL_EXCERPT));
    assert.equal(verdict.gap, true);
    assert.deepEqual(verdict.reasons, [
      "targetSdkVersion 37",
      "allowBackup false",
      "dataExtractionRules absent",
      "fullBackupContent absent",
    ]);
  });

  void it("is not a gap once dataExtractionRules is set (synthetic)", () => {
    assert.equal(backupHardeningGap(parseManifestBackupRules(WITH_RULES)).gap, false);
  });

  void it("is not a gap below API 31, where the rules do not govern backup", () => {
    const old = REAL_EXCERPT.replace("targetSdkVersion(0x01010270)=37", "targetSdkVersion(0x01010270)=30");
    assert.equal(backupHardeningGap(parseManifestBackupRules(old)).gap, false);
    assert.equal(RULES_API_LEVEL, 31);
  });

  void it("is not a gap when allowBackup is not false, and never guesses a missing reading", () => {
    const allowed = REAL_EXCERPT.replace("allowBackup(0x01010280)=false", "allowBackup(0x01010280)=true");
    assert.equal(backupHardeningGap(parseManifestBackupRules(allowed)).gap, false);
    const none = backupHardeningGap(parseManifestBackupRules(""));
    assert.equal(none.gap, false);
    assert.equal(none.reasons[0], "targetSdkVersion not in the manifest");
  });
});
