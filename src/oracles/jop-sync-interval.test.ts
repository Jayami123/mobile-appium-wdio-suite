import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { EXPECTED_INTERVAL, postRestoreWaitMs } from "./jop-sync-interval.js";

void describe("EXPECTED_INTERVAL", () => {
  void it("is 5 minutes, the value shown on the Synchronization screen in CI run 46680534971", () => {
    assert.deepEqual(EXPECTED_INTERVAL, { label: "5 minutes", minutes: 5 });
  });
});

void describe("postRestoreWaitMs", () => {
  void it("is the interval plus the 120 s margin: 420 s for 5 minutes", () => {
    assert.equal(postRestoreWaitMs(EXPECTED_INTERVAL), 420_000);
  });

  void it("is the interval alone when the margin is zero", () => {
    assert.equal(postRestoreWaitMs(EXPECTED_INTERVAL, 0), 300_000);
  });
});
