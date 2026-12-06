import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { badgingPermissions, exportedSet, findAapt2, isExported, parseManifestComponents } from "./aapt.js";

const PKG = "com.example.app";
const AN = "http://schemas.android.com/apk/res/android";
const XMLTREE = `N: android=${AN} (line=2)
  E: manifest (line=2)
    A: android:versionCode(0x0101021b)=30000113
    E: uses-permission (line=11)
      A: ${AN}:name(0x01010003)="android.permission.VIBRATE" (Raw: "android.permission.VIBRATE")
    E: application (line=21)
      E: activity (line=30)
        A: ${AN}:name(0x01010003)="com.example.app.widget.PickActivity" (Raw: ".widget.PickActivity")
        A: ${AN}:exported(0x01010010)=true
        E: intent-filter (line=34)
          E: action (line=35)
            A: ${AN}:name(0x01010003)="android.appwidget.action.APPWIDGET_CONFIGURE" (Raw: "android.appwidget.action.APPWIDGET_CONFIGURE")
      E: activity (line=40)
        A: ${AN}:name(0x01010003)=".MainActivity" (Raw: ".MainActivity")
        A: ${AN}:exported(0x01010010)=(type 0x12)0xffffffff
        E: intent-filter (line=44)
          E: action (line=45)
            A: ${AN}:name(0x01010003)="android.intent.action.MAIN" (Raw: "android.intent.action.MAIN")
      E: receiver (line=60)
        A: ${AN}:name(0x01010003)=".widget.TodoWidget" (Raw: ".widget.TodoWidget")
        A: ${AN}:exported(0x01010010)=false
        E: intent-filter (line=64)
          E: action (line=65)
            A: ${AN}:name(0x01010003)="android.appwidget.action.APPWIDGET_UPDATE" (Raw: "android.appwidget.action.APPWIDGET_UPDATE")
      E: service (line=70)
        A: ${AN}:name(0x01010003)=".ReadAloudService" (Raw: ".ReadAloudService")
        A: ${AN}:exported(0x01010010)=(type 0x12)0x0
      E: provider (line=80)
        A: ${AN}:name(0x01010003)="androidx.core.content.FileProvider" (Raw: "androidx.core.content.FileProvider")
        A: ${AN}:exported(0x01010010)=false
      E: activity (line=90)
        A: ${AN}:name(0x01010003)=".NoAttr" (Raw: ".NoAttr")
        E: intent-filter (line=91)
          E: action (line=92)
            A: ${AN}:name(0x01010003)="android.intent.action.VIEW" (Raw: "android.intent.action.VIEW")
`;

void describe("parseManifestComponents", () => {
  const parsed = parseManifestComponents(XMLTREE, PKG);

  void it("reads kind, name, the explicit exported value, filters and actions", () => {
    assert.equal(parsed.length, 6);
    const main = parsed.find((c) => c.name === `${PKG}.MainActivity`);
    assert.ok(main);
    assert.equal(main.exported, true);
    assert.deepEqual(main.actions, ["android.intent.action.MAIN"]);
    assert.equal(parsed.find((c) => c.name.endsWith("TodoWidget"))?.exported, false);
    assert.equal(parsed.find((c) => c.name.endsWith("ReadAloudService"))?.exported, false);
    assert.equal(parsed.find((c) => c.name.endsWith("NoAttr"))?.exported, undefined);
  });

  void it("applies the exported rule: explicit true, or a filter without the attribute", () => {
    assert.deepEqual(exportedSet(parsed), [
      `activity ${PKG}.MainActivity`,
      `activity ${PKG}.NoAttr`,
      `activity com.example.app.widget.PickActivity`,
    ]);
    assert.equal(
      isExported({ kind: "receiver", name: "r", exported: false, hasIntentFilter: true, actions: [] }),
      false,
    );
  });

  void it("returns nothing for empty or unrelated text", () => {
    assert.deepEqual(parseManifestComponents("", PKG), []);
    assert.deepEqual(parseManifestComponents("no manifest here", PKG), []);
  });
});

void describe("badgingPermissions and findAapt2", () => {
  void it("reads the permission names from badging", () => {
    const badging = [
      "package: name='a.b'",
      "uses-permission: name='android.permission.VIBRATE'",
      "uses-permission-sdk-23: name='android.permission.RECORD_AUDIO'",
      "uses-feature: name='x'",
    ].join("\n");
    assert.deepEqual(badgingPermissions(badging), ["android.permission.VIBRATE", "android.permission.RECORD_AUDIO"]);
    assert.deepEqual(badgingPermissions(""), []);
  });

  void it("finds nothing when no SDK path exists", () => {
    assert.equal(findAapt2({ ANDROID_HOME: "/nonexistent-sdk-path-for-test" }, []), undefined);
  });
});
