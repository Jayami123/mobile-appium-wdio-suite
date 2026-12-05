import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { laneFromArgv, parseLane } from "./lane.js";

void describe("laneFromArgv", () => {
  void it("maps a suite to its lane", () => {
    assert.equal(laneFromArgv(["node", "wdio", "run", "wdio.conf.ts", "--suite", "ex"]), "elementx");
    assert.equal(laneFromArgv(["wdio", "run", "wdio.conf.ts", "--suite", "ot"]), "opentodo");
    assert.equal(laneFromArgv(["wdio", "run", "wdio.conf.ts", "--suite", "af"]), "artefact");
    assert.equal(laneFromArgv(["wdio", "run", "wdio.conf.ts", "--suite", "afd"]), "artefact");
  });

  void it("gives nothing without a known suite", () => {
    assert.equal(laneFromArgv(["node", "--test"]), undefined);
    assert.equal(laneFromArgv(["--suite", "other"]), undefined);
    assert.equal(laneFromArgv(["--suite"]), undefined);
    assert.equal(parseLane("nextcloud"), undefined);
    assert.equal(parseLane("opentodo"), "opentodo");
    assert.equal(parseLane("artefact"), "artefact");
  });
});
