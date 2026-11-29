import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { isLaneTitle, laneBodyMarker, laneTitle, laneTitlePrefix } from "./jop-sync-titles.js";

void describe("lane titles", () => {
  void it("builds l4-<case>-<hex>", () => {
    assert.equal(laneTitle("sync4", "a1b2c3"), "l4-sync4-a1b2c3");
    assert.equal(laneBodyMarker("sync4", "a1b2c3"), "l4 body sync4 a1b2c3");
  });

  void it("refuses a case id or hex outside the safe set", () => {
    assert.throws(() => laneTitle("Sync-4", "a1b2c3"));
    assert.throws(() => laneTitle("sync4", "XYZ"));
    assert.throws(() => laneTitle("sync4", "abc"));
  });

  void it("recognises lane titles and rejects anything else", () => {
    assert.equal(isLaneTitle("l4-sync4-a1b2c3"), true);
    assert.equal(isLaneTitle("Welcome!"), false);
    assert.equal(laneTitlePrefix(), "l4-");
  });
});
