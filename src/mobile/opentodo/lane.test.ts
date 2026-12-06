import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { laneFromArgv, parseLane } from "../lane.js";

/** The lane jobs set P3_LANE because laneFromArgv does not know their suite names (plan decision D1). */
void describe("OpenTodo lane resolution", () => {
  const suites = ["ot-l1-core", "ot-l1-sess", "ot-l1-account", "ot-l1-member"];
  const lane2 = ["ot-l2-masvs", "ot-l2-enc", "ot-l2-net", "ot-l2-ui"];

  void it("the lane suites are unknown to laneFromArgv, so P3_LANE decides", () => {
    for (const suite of suites) {
      assert.equal(laneFromArgv(["node", "wdio", "run", "wdio.conf.ts", "--suite", suite]), undefined);
    }
    assert.equal(parseLane("opentodo"), "opentodo");
    // wdio.conf.ts: laneFromArgv(process.argv) ?? parseLane(process.env["P3_LANE"])
    const lane = laneFromArgv(["--suite", "ot-l1-core"]) ?? parseLane("opentodo");
    assert.equal(lane, "opentodo");
  });

  void it("wdio.conf.ts declares every lane suite and each job runs its own suite through ot-root.sh", () => {
    const conf = readFileSync("wdio.conf.ts", "utf8");
    const workflow = readFileSync(".github/workflows/pr.yml", "utf8");
    for (const suite of suites) {
      assert.match(conf, new RegExp(`"${suite}": \\["\\./tests/lane-opentodo/lane1/`));
      assert.match(workflow, new RegExp(`script: bash scripts/ci/ot-root\\.sh ${suite} opentodo`));
    }
    assert.doesNotMatch(workflow, /ot-l1-discovery/);
  });

  void it("the lane 2 suites resolve through P3_LANE and each has its own job", () => {
    const conf = readFileSync("wdio.conf.ts", "utf8");
    const workflow = readFileSync(".github/workflows/pr.yml", "utf8");
    for (const suite of lane2) {
      assert.equal(laneFromArgv(["--suite", suite]), undefined);
      assert.match(conf, new RegExp(`"${suite}": \\["\\./tests/lane-opentodo/lane2/`));
      assert.match(workflow, new RegExp(`script: bash scripts/ci/ot-root\\.sh ${suite} opentodo`));
    }
    assert.doesNotMatch(workflow, /ot-l2-discovery/);
  });

  void it("the smoke suite keeps its own mapping", () => {
    assert.equal(laneFromArgv(["--suite", "ot"]), "opentodo");
  });
});
