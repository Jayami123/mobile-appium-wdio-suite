import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { expectedDefect, namedSkip } from "./verdicts.js";

void describe("expectedDefect", () => {
  void it("records the id and the evidence reference", () => {
    assert.deepEqual(expectedDefect("SAMPLE-BUG-001", "run 46184982762"), {
      kind: "expected-defect",
      id: "SAMPLE-BUG-001",
      evidence: "run 46184982762",
    });
  });

  void it("refuses to be used without evidence", () => {
    assert.throws(() => expectedDefect("SAMPLE-BUG-001", "  "), /evidence/);
  });
});

void describe("namedSkip", () => {
  void it("records a documented reason", () => {
    assert.deepEqual(namedSkip("no KVM on the local machine"), {
      kind: "named-skip",
      reason: "no KVM on the local machine",
    });
  });

  void it("refuses an empty reason", () => {
    assert.throws(() => namedSkip(""), /reason/);
  });
});
