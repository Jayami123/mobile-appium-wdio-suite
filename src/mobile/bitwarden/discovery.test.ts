import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  afterAction,
  centre,
  MAX_WAITS,
  POST_LOGIN_WAITS,
  NEW_WALK,
  nextAction,
  parseNodes,
  screenSignature,
  type Expect,
  type WalkState,
} from "./discovery.js";

// Synthetic fixtures in the UiAutomator2 page-source shape. They test the walk logic only; they are not evidence of
// what the app shows.
const node = (attrs: Record<string, string>): string =>
  `<android.widget.X ${Object.entries(attrs)
    .map(([k, v]) => `${k}="${v}"`)
    .join(" ")} />`;
const screen = (...nodes: string[]): string => `<hierarchy>${nodes.join("")}</hierarchy>`;
const act = (xml: string, state: WalkState = NEW_WALK, expect?: Expect) => nextAction(parseNodes(xml), state, expect);

void describe("parseNodes", () => {
  void it("reads the attributes, unescapes entities and computes the centre", () => {
    const [n] = parseNodes(
      node({
        class: "android.widget.Button",
        "resource-id": "a:id/b",
        text: "A &amp; B &#10;",
        clickable: "true",
        bounds: "[10,20][30,60]",
      }),
    );
    assert.ok(n !== undefined);
    assert.equal(n.resourceId, "a:id/b");
    assert.equal(n.text, "A & B \n");
    assert.equal(n.clickable, true);
    assert.deepEqual(centre(n), { x: 20, y: 40 });
  });
});

void describe("nextAction", () => {
  const field = (id: string, extra: Record<string, string> = {}): string =>
    node({ class: "android.widget.EditText", "resource-id": id, bounds: "[0,0][100,50]", ...extra });
  const button = (text: string, extra: Record<string, string> = {}): string =>
    node({ class: "android.widget.Button", text, clickable: "true", bounds: "[0,0][100,50]", ...extra });

  void it("denies a system permission dialog first", () => {
    const xml = screen(
      node({ "resource-id": "com.android.permissioncontroller:id/permission_deny_button", bounds: "[0,0][10,10]" }),
      field("EmailAddressEntry"),
    );
    const a = act(xml);
    assert.ok(a.kind === "tap" && a.why === "permission-deny");
  });

  const regionDialog = screen(
    node({ "resource-id": "AlertPopup", bounds: "[0,165][320,499]" }),
    node({ "resource-id": "AlertRadioButtonOption", clickable: "true", bounds: "[0,291][320,347]" }),
    node({ "resource-id": "AlertRadioButtonOptionName", text: "bitwarden.eu", bounds: "[56,309][149,329]" }),
    node({ "resource-id": "AlertRadioButtonOption", clickable: "true", bounds: "[0,347][320,403]" }),
    node({ "resource-id": "AlertRadioButtonOptionName", text: "Self-hosted", bounds: "[56,365][141,385]" }),
  );

  void it("taps the Self-hosted row from a dump that holds the region dialog alone", () => {
    const a = act(regionDialog);
    assert.ok(a.kind === "tap" && a.why === "region-self-hosted");
    assert.deepEqual(centre(a.node), { x: 160, y: 375 });
    assert.equal(a.node.clickable, true);
  });

  void it("counts a field that holds the expected text as typed, from the dump alone", () => {
    const expect = { server: "https://10.0.2.2:8449", email: "qa@example.test" };
    const env = (text: string): string =>
      screen(field("ServerUrlEntry", { text }), button("Save", { "resource-id": "SaveButton" }));
    assert.ok(act(env(""), NEW_WALK, expect).kind === "type");
    const saved = act(env("https://10.0.2.2:8449"), NEW_WALK, expect);
    assert.ok(saved.kind === "tap" && saved.why === "server-save");
  });

  void it("walks the landing screen: region selector, self-hosted, server, save, email, continue", () => {
    let state = NEW_WALK;
    const landing = screen(
      field("EmailAddressEntry"),
      node({ "resource-id": "RegionSelectorDropdown", bounds: "[0,0][10,10]", clickable: "true" }),
      button("Continue", { "resource-id": "ContinueButton" }),
    );
    let a = act(landing, state);
    assert.ok(a.kind === "tap" && a.why === "region-selector");
    state = afterAction(state, a);

    // The region dialog alone in the dump, as in the real dump 004-walk-03.xml (the landing nodes are not in it).
    const dialog = regionDialog;
    a = act(dialog, state);
    assert.ok(a.kind === "tap" && a.why === "region-self-hosted");
    state = afterAction(state, a);

    // Still the landing screen during the transition: nothing is typed before the server is saved.
    assert.equal(act(landing, state).kind, "wait");
    state = afterAction(state, { kind: "wait" });

    const env = screen(field("ServerUrlEntry"), button("Save", { "resource-id": "SaveButton" }));
    a = act(env, state);
    assert.ok(a.kind === "type" && a.field === "server");
    state = afterAction(state, a);
    a = act(env, state);
    assert.ok(a.kind === "tap" && a.why === "server-save");
    state = afterAction(state, a);

    a = act(landing, state);
    assert.ok(a.kind === "type" && a.field === "email");
    state = afterAction(state, a);
    a = act(landing, state);
    assert.ok(a.kind === "tap" && a.why === "email-continue");
  });

  void it("finds the password field by MasterPasswordEntry (it reports password=false), types once, taps log in once", () => {
    let state = NEW_WALK;
    const login = screen(
      field("MasterPasswordEntry", { password: "false" }),
      button("", { "resource-id": "LogInWithMasterPasswordButton" }),
    );
    let a = act(login, state);
    assert.ok(a.kind === "type" && a.field === "password");
    state = afterAction(state, a);
    a = act(login, state);
    assert.ok(a.kind === "tap" && a.why === "log-in-with-master-password");
    state = afterAction(state, a);
    assert.equal(state.loginTapped, true);
  });

  void it("after the log-in tap: waits, stops at the vault, and stops on an unknown screen without tapping", () => {
    const state: WalkState = { ...NEW_WALK, passwordTyped: true, loginTapped: true };
    const overlay = screen(button("Not now"), button("OK"));
    assert.equal(act(overlay, state).kind, "wait");
    const vault = act(screen(node({ "content-desc": "Add item", bounds: "[0,0][10,10]" })), state);
    assert.ok(vault.kind === "stop" && /vault-like/.test(vault.reason));
    const late = act(overlay, { ...state, waits: POST_LOGIN_WAITS });
    assert.ok(late.kind === "stop" && /no tap guessed/.test(late.reason));
  });

  void it("dismisses a not-now overlay and stops at a vault-like screen", () => {
    const overlay = act(screen(button("Not now")));
    assert.ok(overlay.kind === "tap" && overlay.why === "overlay-not-now");
    const vault = act(screen(node({ "content-desc": "Add item", bounds: "[0,0][10,10]" })));
    assert.equal(vault.kind, "stop");
  });

  void it("stops after the wait limit and counts waits", () => {
    let state = NEW_WALK;
    for (let i = 0; i < MAX_WAITS; i++) {
      const a = act(screen(), state);
      assert.equal(a.kind, "wait");
      state = afterAction(state, a);
    }
    assert.equal(act(screen(), state).kind, "stop");
  });

  void it("gives the same signature for the same screen and another for another", () => {
    const a = parseNodes(screen(button("Save")));
    const b = parseNodes(screen(button("Continue")));
    assert.equal(screenSignature(a), screenSignature(parseNodes(screen(button("Save")))));
    assert.notEqual(screenSignature(a), screenSignature(b));
  });
});
