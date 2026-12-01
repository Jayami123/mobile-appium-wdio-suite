import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { postRestoreWaitMs, shortestInterval } from "./jop-sync-interval.js";

void describe("shortestInterval", () => {
  void it("chooses the smallest recognised option, across minutes, hours and days", () => {
    assert.deepEqual(shortestInterval(["Disabled", "30 minutes", "5 minutes", "1 hour", "2 days"]), {
      label: "5 minutes",
      minutes: 5,
    });
    assert.deepEqual(shortestInterval(["1 hour", "1 day", "10 minutes"]), { label: "10 minutes", minutes: 10 });
    assert.deepEqual(shortestInterval(["2 hours", "90 minutes"]), { label: "90 minutes", minutes: 90 });
  });

  void it("ignores Disabled, blank and unrecognised labels instead of guessing", () => {
    assert.deepEqual(shortestInterval(["Disabled", "", "Opens dropdown", "5 minute", "3 minutes"]), {
      label: "3 minutes",
      minutes: 3,
    });
  });

  void it("refuses a dropdown with no recognised interval", () => {
    assert.throws(() => shortestInterval(["Disabled", "never"]), /precondition: no recognised/);
    assert.throws(() => shortestInterval([]), /precondition: no recognised/);
  });
});

void describe("postRestoreWaitMs", () => {
  void it("is the chosen interval plus the margin, in milliseconds", () => {
    assert.equal(postRestoreWaitMs({ label: "5 minutes", minutes: 5 }), 5 * 60_000 + 120_000);
    assert.equal(postRestoreWaitMs({ label: "5 minutes", minutes: 5 }, 0), 5 * 60_000);
  });
});
