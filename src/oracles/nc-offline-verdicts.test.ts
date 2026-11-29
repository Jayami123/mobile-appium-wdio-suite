import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertEveryCaseOnce,
  deferredVerdict,
  expectedDefectVerdict,
  LANE1_CASE_IDS,
  type Lane1Verdict,
  namedSkipVerdict,
  passVerdict,
  verdictsJson,
} from "./nc-offline-verdicts.js";

const ALL_PASS: Lane1Verdict[] = LANE1_CASE_IDS.map((id) => passVerdict(id, "run 1 artifact x"));

void describe("nc-offline-verdicts: building verdicts", () => {
  void it("builds a pass with evidence", () => {
    assert.deepEqual(passVerdict("P3-NC-OFF-006", "run 46199668235"), {
      caseId: "P3-NC-OFF-006",
      kind: "pass",
      evidence: "run 46199668235",
    });
  });

  void it("refuses an unknown case id and an empty evidence", () => {
    assert.throws(() => passVerdict("P3-NC-OFF-009", "x"), /unknown Lane 1 case id/);
    assert.throws(() => passVerdict("P3-NC-OFF-001", "  "), /pass evidence is required/);
  });

  void it("requires two separate runs for an expected defect", () => {
    assert.throws(
      () => expectedDefectVerdict("P3-NC-OFF-004", "rename-lost", ["46199668235", "46199668235"], "artifact y"),
      /two separate runs/,
    );
    const v = expectedDefectVerdict("P3-NC-OFF-004", "rename-lost", ["46199668235", "46200000001"], "artifact y");
    assert.equal(v.kind, "expected-defect");
  });

  void it("requires a documented reason for a named skip", () => {
    assert.throws(() => namedSkipVerdict("P3-NC-OFF-005", " ", "run 1"), /namedSkip reason is required/);
    assert.equal(namedSkipVerdict("P3-NC-OFF-005", "no UI", "run 1").kind, "named-skip");
  });

  void it("requires a reason and evidence for a deferral", () => {
    assert.throws(() => deferredVerdict("P3-NC-OFF-002", "", "run 1"), /deferred reason is required/);
    assert.throws(() => deferredVerdict("P3-NC-OFF-002", "cap", ""), /deferred evidence is required/);
    assert.equal(deferredVerdict("P3-NC-OFF-002", "cap reached", "run 46199668235").kind, "deferred");
  });
});

void describe("nc-offline-verdicts: completeness and the file", () => {
  void it("accepts every case exactly once", () => {
    assert.doesNotThrow(() => {
      assertEveryCaseOnce(ALL_PASS);
    });
  });

  void it("names the missing and repeated case ids", () => {
    const missing = ALL_PASS.slice(1);
    assert.throws(() => {
      assertEveryCaseOnce(missing);
    }, /missing \[P3-NC-OFF-001\]/);
    const repeated = [...ALL_PASS, passVerdict("P3-NC-OFF-001", "again")];
    assert.throws(() => {
      assertEveryCaseOnce(repeated);
    }, /repeated \[P3-NC-OFF-001\]/);
  });

  void it("writes stable JSON sorted by case id and carries the lane name", () => {
    const shuffled = [...ALL_PASS].reverse();
    const parsed = JSON.parse(verdictsJson(shuffled)) as { lane: string; verdicts: { caseId: string }[] };
    assert.equal(parsed.lane, "p3-nc-offline-sync");
    assert.deepEqual(
      parsed.verdicts.map((v) => v.caseId),
      [...LANE1_CASE_IDS],
    );
  });

  void it("refuses to write an incomplete file", () => {
    assert.throws(() => verdictsJson(ALL_PASS.slice(0, 3)), /missing/);
  });
});
