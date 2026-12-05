import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { laneFromArgv, parseLane } from "../lane.js";

/** The lane jobs set P3_LANE because laneFromArgv does not know their suite names (plan decision D1). */
void describe("OpenTodo lane resolution", () => {
  const suites = ["ot-l1-discovery", "ot-l1-core", "ot-l1-sess", "ot-l1-member"];

  void it("the lane suites are unknown to laneFromArgv, so P3_LANE decides", () => {
    for (const suite of suites) {
      assert.equal(laneFromArgv(["node", "wdio", "run", "wdio.conf.ts", "--suite", suite]), undefined);
    }
    assert.equal(parseLane("opentodo"), "opentodo");
    // wdio.conf.ts: laneFromArgv(process.argv) ?? parseLane(process.env["P3_LANE"])
    const lane = laneFromArgv(["--suite", "ot-l1-core"]) ?? parseLane("opentodo");
    assert.equal(lane, "opentodo");
  });

  void it("the smoke suite keeps its own mapping", () => {
    assert.equal(laneFromArgv(["--suite", "ot"]), "opentodo");
  });
});
