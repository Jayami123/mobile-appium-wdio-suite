import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { isForeground, parseFocus } from "./foreground.js";

void describe("parseFocus", () => {
  void it("reads package and activity from mCurrentFocus", () => {
    const f = parseFocus("  mCurrentFocus=Window{4f2a1b u0 app.opentodo/app.opentodo.MainActivity}\n");
    assert.deepEqual(f, { pkg: "app.opentodo", activity: "app.opentodo.MainActivity" });
  });

  void it("gives nothing for a null focus or other text", () => {
    assert.equal(parseFocus("  mCurrentFocus=null\n"), undefined);
    assert.equal(parseFocus(""), undefined);
    assert.equal(parseFocus("mCurrentFocus=Window{1 u0 StatusBar}"), undefined);
  });
});

void describe("isForeground", () => {
  void it("is false whenever the focus is unknown or another package", () => {
    assert.equal(isForeground(undefined, "app.opentodo"), false);
    assert.equal(isForeground({ pkg: "com.android.chooser", activity: "x" }, "app.opentodo"), false);
    assert.equal(isForeground({ pkg: "app.opentodo", activity: "x" }, ""), false);
    assert.equal(isForeground({ pkg: "app.opentodo", activity: "x" }, "app.opentodo"), true);
  });
});
