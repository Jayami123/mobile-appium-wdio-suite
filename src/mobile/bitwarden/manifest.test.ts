import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { diffExported, fullName, parseManifest, SOURCE_EXPORTED } from "./manifest.js";

// The shape of `aapt2 dump xmltree` (indentation by element depth, attributes two columns in).
const SAMPLE = `N: android=http://schemas.android.com/apk/res/android (line=2)
  E: manifest (line=2)
    A: package="com.x8bit.bitwarden" (Raw: "com.x8bit.bitwarden")
    E: application (line=33)
      A: http://schemas.android.com/apk/res/android:allowBackup(0x01010280)=false
      A: http://schemas.android.com/apk/res/android:fullBackupContent(0x01010412)=@0x7f150001
      A: http://schemas.android.com/apk/res/android:dataExtractionRules(0x0101063d)=@0x7f150000
      E: activity (line=51)
        A: http://schemas.android.com/apk/res/android:name(0x01010003)="com.x8bit.bitwarden.MainActivity" (Raw: "com.x8bit.bitwarden.MainActivity")
        A: http://schemas.android.com/apk/res/android:exported(0x01010010)=true
        E: intent-filter (line=60)
          A: http://schemas.android.com/apk/res/android:priority(0x0101001c)=1
      E: activity (line=79)
        A: http://schemas.android.com/apk/res/android:name(0x01010003)=".CredentialActivity" (Raw: ".CredentialActivity")
        A: http://schemas.android.com/apk/res/android:exported(0x01010010)=false
      E: service (line=240)
        A: http://schemas.android.com/apk/res/android:name(0x01010003)="com.x8bit.bitwarden.Autofill.AutofillService" (Raw: "x")
        A: http://schemas.android.com/apk/res/android:exported(0x01010010)=(type 0x12)0xffffffff
      E: provider (line=222)
        A: http://schemas.android.com/apk/res/android:name(0x01010003)="androidx.core.content.FileProvider" (Raw: "x")
        A: http://schemas.android.com/apk/res/android:exported(0x01010010)=false
`;

void describe("manifest", () => {
  void it("reads the backup attributes and every component's exported flag", () => {
    const facts = parseManifest(SAMPLE);
    assert.equal(facts.fullBackupContent, true);
    assert.equal(facts.dataExtractionRules, true);
    assert.deepEqual(
      facts.components.map((c) => [c.kind, c.name, c.exported]),
      [
        ["activity", "com.x8bit.bitwarden.MainActivity", true],
        ["activity", ".CredentialActivity", false],
        ["service", "com.x8bit.bitwarden.Autofill.AutofillService", true],
        ["provider", "androidx.core.content.FileProvider", false],
      ],
    );
  });
  void it("compares the built exported set with the source allowlist, both ways", () => {
    const facts = parseManifest(SAMPLE);
    const diff = diffExported(facts, "com.x8bit.bitwarden");
    assert.deepEqual(diff.unexpected, []);
    assert.equal(diff.missing.length, SOURCE_EXPORTED.length - 2);
    const extra = parseManifest(SAMPLE.replace("false\n      E: service", "true\n      E: service"));
    assert.deepEqual(diffExported(extra, "com.x8bit.bitwarden").unexpected, ["com.x8bit.bitwarden.CredentialActivity"]);
  });
  void it("fails safe on an empty tree: nothing is exported, everything is missing", () => {
    const diff = diffExported(parseManifest(""), "com.x8bit.bitwarden");
    assert.equal(diff.missing.length, SOURCE_EXPORTED.length);
  });
  void it("expands a leading dot", () => {
    assert.equal(fullName(".X", "p.q"), "p.q.X");
  });

  void it("accepts the guarded library exports and flags an unguarded one", () => {
    const lib = `${SAMPLE}      E: receiver (line=474)
        A: http://schemas.android.com/apk/res/android:name(0x01010003)="androidx.work.impl.diagnostics.DiagnosticsReceiver" (Raw: "x")
        A: http://schemas.android.com/apk/res/android:permission(0x01010006)="android.permission.DUMP" (Raw: "x")
        A: http://schemas.android.com/apk/res/android:exported(0x01010010)=true
`;
    const ok = diffExported(parseManifest(lib), "com.x8bit.bitwarden");
    assert.deepEqual([ok.unexpected, ok.unguarded], [[], []]);
    const bad = diffExported(
      parseManifest(
        lib.replace('permission(0x01010006)="android.permission.DUMP"', 'permission(0x01010006)="p.other"'),
      ),
      "com.x8bit.bitwarden",
    );
    assert.deepEqual(bad.unguarded, ["androidx.work.impl.diagnostics.DiagnosticsReceiver"]);
  });
});
