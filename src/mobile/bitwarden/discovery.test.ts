import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { afterAction, centre, NEW_WALK, nextAction, parseNodes, screenSignature, type WalkState } from "./discovery.js";

// Synthetic fixtures in the UiAutomator2 page-source shape. They test the walk logic only; they are not evidence of
// what the app shows.
const node = (attrs: Record<string, string>): string =>
  `<android.widget.X ${Object.entries(attrs)
    .map(([k, v]) => `${k}="${v}"`)
    .join(" ")} />`;
const screen = (...nodes: string[]): string => `<hierarchy>${nodes.join("")}</hierarchy>`;
const act = (xml: string, state: WalkState = NEW_WALK) => nextAction(parseNodes(xml), state);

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

    const dialog = screen(
      field("EmailAddressEntry"),
      node({ text: "Self-hosted", clickable: "true", bounds: "[0,0][10,10]" }),
    );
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

  void it("types the password once, then taps log in once", () => {
    let state = NEW_WALK;
    const login = screen(
      node({ class: "android.widget.EditText", password: "true", bounds: "[0,0][10,10]" }),
      button("Log in with master password"),
    );
    let a = act(login, state);
    assert.ok(a.kind === "type" && a.field === "password");
    state = afterAction(state, a);
    a = act(login, state);
    assert.ok(a.kind === "tap" && a.why === "log-in-with-master-password");
    state = afterAction(state, a);
    assert.equal(act(login, state).kind, "wait");
  });

  void it("dismisses a not-now overlay and stops at a vault-like screen", () => {
    const overlay = act(screen(button("Not now")));
    assert.ok(overlay.kind === "tap" && overlay.why === "overlay-not-now");
    const vault = act(screen(node({ "content-desc": "Add item", bounds: "[0,0][10,10]" })));
    assert.equal(vault.kind, "stop");
  });

  void it("stops after the wait limit and counts waits", () => {
    let state = NEW_WALK;
    for (let i = 0; i < 12; i++) {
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
