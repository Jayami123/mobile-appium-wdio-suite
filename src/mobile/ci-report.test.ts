import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { buildSummary, lastStep, tailLines } from "./ci-report.js";

void describe("tailLines", () => {
  void it("keeps the last lines and ignores the trailing newline", () => {
    assert.equal(tailLines("a\r\nb\r\nc\r\n", 2), "b\nc");
    assert.equal(tailLines("a", 5), "a");
  });
});

void describe("buildSummary", () => {
  const actionLog = "step: launch\nlaunch: ok\nstep: sign-in\nsign-in: clicked\n";

  void it("names the failing step, the last action lines and the artifact", () => {
    const text = buildSummary({ lane: "elementx", exitCode: 1, actionLog, artifactName: "p3-x-1", lines: 2 });
    assert.match(text, /elementx: runner exit 1/);
    assert.match(text, /Failing step: sign-in/);
    assert.match(text, /`p3-x-1`/);
    assert.match(text, /step: sign-in\nsign-in: clicked/);
    assert.doesNotMatch(text, /launch: ok/);
  });

  void it("copes with an empty log", () => {
    assert.equal(lastStep(""), undefined);
    assert.match(buildSummary({ lane: "x", exitCode: 0, actionLog: "", artifactName: "a" }), /none logged/);
  });
});
