import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { laneFromArgv, parseLane } from "../lane.js";

/** D2: the new bw-l1-* and bw-l2-* suites are not in lane.ts, so P3_LANE decides, as wdio.conf.ts does. */
void describe("bitwarden lane resolution", () => {
  void it("an unknown suite name gives no lane from argv, and P3_LANE=bitwarden decides", () => {
    for (const suite of ["bw-l1-lock", "bw-l1-server", "bw-l1-rate", "bw-l2-masvs", "bw-l2-screen", "bw-l2-net"]) {
      const lane = laneFromArgv(["node", "wdio", "run", "wdio.conf.ts", "--suite", suite]) ?? parseLane("bitwarden");
      assert.equal(lane, "bitwarden", suite);
    }
  });
  void it("the plain bw suite still resolves from argv, and without P3_LANE an unknown suite has no lane", () => {
    assert.equal(laneFromArgv(["--suite", "bw"]), "bitwarden");
    assert.equal(laneFromArgv(["--suite", "bw-l1-lock"]) ?? parseLane(undefined), undefined);
  });
});
