import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEEP_IDLE, deepIdleProven, deepIdleRestored, forcedIntoDeepIdle, parseDeepState } from "./nc-offline-doze.js";

// Fixtures are the exact outputs printed by the probe runs.
const FORCED = "Now forced in to deep idle mode";
const LIGHT_REFUSED = "Unable to go light idle; stopped at ACTIVE";

void describe("nc-offline-doze: commands", () => {
  void it("enables deep before forcing idle (the order that works on this image)", () => {
    assert.equal(DEEP_IDLE.enable, "dumpsys deviceidle enable deep");
    assert.equal(DEEP_IDLE.forceIdle, "cmd deviceidle force-idle");
    assert.equal(DEEP_IDLE.state, "dumpsys deviceidle get deep");
  });

  void it("never uses force-idle light (refused on this image)", () => {
    assert.equal(
      Object.values(DEEP_IDLE).some((c) => c.includes("light")),
      false,
    );
  });
});

void describe("nc-offline-doze: state parsing", () => {
  void it("reads IDLE and ACTIVE", () => {
    assert.equal(parseDeepState("IDLE\n"), "IDLE");
    assert.equal(parseDeepState("ACTIVE"), "ACTIVE");
  });

  void it("refuses any other output rather than guessing", () => {
    assert.throws(() => parseDeepState("Unable to go deep idle; not enabled"), /unexpected deep state/);
    assert.throws(() => parseDeepState(""), /unexpected deep state/);
  });
});

void describe("nc-offline-doze: forced idle and the proof", () => {
  void it("confirms deep idle from the force-idle output", () => {
    assert.equal(forcedIntoDeepIdle(FORCED), true);
  });

  void it("does not confirm deep idle from the light refusal", () => {
    assert.equal(forcedIntoDeepIdle(LIGHT_REFUSED), false);
  });

  void it("proves the window only for ACTIVE, forced, then IDLE", () => {
    assert.equal(deepIdleProven("ACTIVE", FORCED, "IDLE"), true);
  });

  void it("does not prove the window when the force was not confirmed", () => {
    assert.equal(deepIdleProven("ACTIVE", LIGHT_REFUSED, "IDLE"), false);
  });

  void it("does not prove the window when deep did not read IDLE during it", () => {
    assert.equal(deepIdleProven("ACTIVE", FORCED, "ACTIVE"), false);
  });

  void it("does not prove the window when deep was already IDLE before the force", () => {
    assert.equal(deepIdleProven("IDLE", FORCED, "IDLE"), false);
  });

  void it("counts the restore as complete only at ACTIVE", () => {
    assert.equal(deepIdleRestored("ACTIVE"), true);
    assert.equal(deepIdleRestored("IDLE"), false);
  });
});
