import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  byId,
  byText,
  caListingOk,
  centre,
  clickableAncestor,
  describeScreen,
  findPermissionDialog,
  parseFocus,
  parseNodes,
} from "./ui.js";

// Excerpts of real dumps. Element X notifications screen: run 47400560542, artifact p3-probe-ex, ui/009-attempt-https-sp11-step-1.xml.
const EX_NOTIFICATIONS = `<hierarchy rotation="0">
<android.widget.LinearLayout index="0" package="io.element.android.x" class="android.widget.LinearLayout" resource-id="io.element.android.x:id/action_bar_root" clickable="false" bounds="[0,0][320,640]">
<android.widget.TextView index="0" package="io.element.android.x" class="android.widget.TextView" text="Allow notifications and never miss a message" clickable="false" bounds="[20,184][300,238]"/>
<android.view.View index="1" package="io.element.android.x" class="android.view.View" clickable="true" bounds="[36,508][284,556]"><android.widget.TextView index="0" package="io.element.android.x" class="android.widget.TextView" text="OK" clickable="false" bounds="[149,521][172,543]"/></android.view.View>
<android.view.View index="2" package="io.element.android.x" class="android.view.View" clickable="true" bounds="[36,572][284,620]"><android.widget.TextView index="0" package="io.element.android.x" class="android.widget.TextView" text="Not now" clickable="false" bounds="[129,585][191,607]"/></android.view.View>
</android.widget.LinearLayout></hierarchy>`;

// The keyboard's contacts dialog: run 47188211827, artifact p3-probe-ex, ui/005-attempt-https-provider-typed.xml.
const KEYBOARD_DIALOG = `<hierarchy rotation="0">
<android.widget.TextView index="0" package="com.android.permissioncontroller" class="android.widget.TextView" resource-id="com.android.permissioncontroller:id/permission_message" text="Allow Android Keyboard (AOSP) to access your contacts?" clickable="false" bounds="[48,242][272,318]"/>
<android.widget.Button index="1" package="com.android.permissioncontroller" class="android.widget.Button" resource-id="com.android.permissioncontroller:id/permission_allow_button" text="ALLOW" clickable="true" bounds="[48,344][272,400]"/>
<android.widget.Button index="2" package="com.android.permissioncontroller" class="android.widget.Button" resource-id="com.android.permissioncontroller:id/permission_deny_button" text="DON&apos;T ALLOW" clickable="true" bounds="[48,404][272,460]"/>
</hierarchy>`;

void describe("parseNodes", () => {
  void it("reads package, text, clickable and bounds", () => {
    const nodes = parseNodes(EX_NOTIFICATIONS);
    const notNow = nodes.find(byText("Not now"));
    assert.equal(notNow?.pkg, "io.element.android.x");
    assert.equal(notNow.clickable, false);
    assert.deepEqual(notNow.bounds, [129, 585, 191, 607]);
  });

  void it("matches exactly, not by substring", () => {
    const nodes = parseNodes(EX_NOTIFICATIONS);
    assert.equal(nodes.filter(byText("Not")).length, 0);
    assert.equal(nodes.filter(byId("io.element.android.x:id/action_bar_root")).length, 1);
  });
});

void describe("clickableAncestor", () => {
  void it("returns the clickable parent View of the non-clickable Not now text", () => {
    const nodes = parseNodes(EX_NOTIFICATIONS);
    const notNow = nodes.find(byText("Not now"));
    assert.ok(notNow);
    const parent = clickableAncestor(nodes, notNow);
    assert.deepEqual(parent?.bounds, [36, 572, 284, 620]);
    assert.deepEqual(centre(parent), { x: 160, y: 596 });
  });

  void it("does not pick the OK button's parent for Not now", () => {
    const nodes = parseNodes(EX_NOTIFICATIONS);
    const ok = nodes.find(byText("OK"));
    assert.ok(ok);
    assert.deepEqual(clickableAncestor(nodes, ok)?.bounds, [36, 508, 284, 556]);
  });
});

void describe("findPermissionDialog", () => {
  void it("finds the keyboard contacts dialog and its deny button", () => {
    const found = findPermissionDialog(parseNodes(KEYBOARD_DIALOG), "io.element.android.x");
    assert.equal(found?.allowOnly, false);
    assert.equal(found.deny?.pkg, "com.android.permissioncontroller");
    assert.match(found.deny.message, /Android Keyboard/);
  });

  void it("leaves the app's own screen alone, including its own Not now", () => {
    assert.equal(findPermissionDialog(parseNodes(EX_NOTIFICATIONS), "io.element.android.x"), undefined);
  });
});

void describe("parseFocus", () => {
  void it("reads mCurrentFocus first, then the resumed activity", () => {
    const win = "  mCurrentFocus=Window{a1b2c3d u0 io.element.android.x/io.element.android.x.MainActivity}\n";
    assert.deepEqual(parseFocus(win, ""), {
      pkg: "io.element.android.x",
      activity: "io.element.android.x.MainActivity",
    });
    const act = "  topResumedActivity=ActivityRecord{c089876 u0 app.opentodo/.SetupActivity t9}\n";
    assert.deepEqual(parseFocus("", act), { pkg: "app.opentodo", activity: ".SetupActivity" });
  });

  void it("returns undefined when nothing names a component", () => {
    assert.equal(parseFocus("mCurrentFocus=null\n", ""), undefined);
  });
});

void describe("caListingOk", () => {
  void it("accepts owner system, mode 644", () => {
    const ok = "-rw-r--r-- 1 system system u:object_r:user_profile_data_file:s0 1342 2026-12-04 18:40 7d6fca86.0";
    assert.equal(caListingOk(ok, "7d6fca86"), true);
  });

  void it("rejects another owner, another mode or another hash", () => {
    assert.equal(
      caListingOk("-rw------- 1 root root u:object_r:x:s0 1 2026-12-04 18:40 7d6fca86.0", "7d6fca86"),
      false,
    );
    assert.equal(
      caListingOk("-rw-r--r-- 1 system system u:object_r:x:s0 1 2026-12-04 18:40 aaaaaaaa.0", "7d6fca86"),
      false,
    );
  });
});

void describe("describeScreen", () => {
  void it("lists ids and visible names without duplicates", () => {
    const d = describeScreen(parseNodes(EX_NOTIFICATIONS));
    assert.deepEqual(d.ids, ["io.element.android.x:id/action_bar_root"]);
    assert.ok(d.names.includes("Not now"));
  });
});
