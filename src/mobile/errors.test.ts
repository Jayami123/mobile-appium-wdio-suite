import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { isNotReadyError } from "./errors.js";

// The message as WDIO logged it in run 47405274481 (artifact p3-ex-smoke-47405274481, elementx/smoke.log).
const ROOT_NODE =
  "Timed out after 10502ms waiting for the root AccessibilityNodeInfo in the active window. Make sure the active window is not constantly hogging the main UI thread";

void describe("isNotReadyError", () => {
  void it("accepts the UiAutomator2 root-node message", () => {
    assert.equal(isNotReadyError(new Error(ROOT_NODE)), true);
  });

  void it("finds it in the cause chain", () => {
    assert.equal(isNotReadyError(new Error("wrapped", { cause: new Error(ROOT_NODE) })), true);
  });

  void it("rejects an unrelated error and a non-error", () => {
    assert.equal(isNotReadyError(new Error("An element could not be located on the page")), false);
    assert.equal(isNotReadyError(ROOT_NODE), false);
    assert.equal(isNotReadyError(undefined), false);
  });
});
