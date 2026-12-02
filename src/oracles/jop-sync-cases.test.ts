import { strict as assert } from "node:assert";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  buildVerdicts,
  cutProofHolds,
  guardSync002Pass,
  CASE_DEFERRED_EVIDENCE,
  CASE_IDS,
  readFragments,
  validateFragment,
  writeFragment,
  type CaseFragment,
} from "./jop-sync-cases.js";

void describe("case catalogue", () => {
  void it("lists the nine Lane 4 cases once each, in order", () => {
    assert.equal(CASE_IDS.length, 9);
    assert.equal(new Set(CASE_IDS).size, 9);
    assert.equal(CASE_IDS[0], "P3-JOP-SYNC-001");
    assert.equal(CASE_IDS[8], "P3-JOP-SYNC-009");
  });

  void it("gives every case probe evidence for its deferred reason", () => {
    for (const id of CASE_IDS) {
      assert.ok(CASE_DEFERRED_EVIDENCE[id].trim().length > 0, `${id} has no evidence`);
    }
  });
});

void describe("buildVerdicts", () => {
  void it("defers every case that has no fragment, with its evidence", () => {
    const verdicts = buildVerdicts([]);
    assert.equal(verdicts.length, 9);
    assert.ok(verdicts.every((v) => v.kind === "deferred"));
    assert.equal(verdicts[0]?.evidence, CASE_DEFERRED_EVIDENCE["P3-JOP-SYNC-001"]);
  });

  void it("takes a pass or a fail from a fragment, and defers the rest", () => {
    const verdicts = buildVerdicts([
      { caseId: "P3-JOP-SYNC-002", verdict: "pass", evidence: "run 1 artifact a" },
      { caseId: "P3-JOP-SYNC-006", verdict: "fail", evidence: "run 2 artifact b" },
    ]);
    assert.equal(verdicts.find((v) => v.caseId === "P3-JOP-SYNC-002")?.kind, "pass");
    assert.equal(verdicts.find((v) => v.caseId === "P3-JOP-SYNC-006")?.kind, "fail");
    assert.equal(verdicts.filter((v) => v.kind === "deferred").length, 7);
  });

  void it("refuses two fragments for one case", () => {
    const f: CaseFragment = { caseId: "P3-JOP-SYNC-002", verdict: "pass", evidence: "x" };
    assert.throws(() => buildVerdicts([f, f]));
  });
});

void describe("validateFragment", () => {
  void it("accepts a well-formed fragment", () => {
    const f = validateFragment({ caseId: "P3-JOP-SYNC-002", verdict: "pass", evidence: "run 9" });
    assert.equal(f.verdict, "pass");
  });

  void it("refuses an unknown case id, an unknown verdict, and empty evidence", () => {
    assert.throws(() => validateFragment({ caseId: "P3-JOP-SYNC-042", verdict: "pass", evidence: "x" }));
    assert.throws(() => validateFragment({ caseId: "P3-JOP-SYNC-002", verdict: "maybe", evidence: "x" }));
    assert.throws(() => validateFragment({ caseId: "P3-JOP-SYNC-002", verdict: "pass", evidence: " " }));
    assert.throws(() => validateFragment("not an object"));
  });
});

void describe("fragment files", () => {
  void it("writes a fragment and reads it back; a bad file throws instead of being skipped", () => {
    const dir = mkdtempSync(join(tmpdir(), "lane4-fragments-"));
    try {
      writeFragment(dir, { caseId: "P3-JOP-SYNC-002", verdict: "pass", evidence: "run 9 artifact" });
      const read = readFragments(dir);
      assert.deepEqual(read, [{ caseId: "P3-JOP-SYNC-002", verdict: "pass", evidence: "run 9 artifact" }]);
      writeFileSync(join(dir, "bad.json"), JSON.stringify({ caseId: "nope", verdict: "pass", evidence: "x" }));
      assert.throws(() => readFragments(dir));
      assert.match(readFileSync(join(dir, "P3-JOP-SYNC-002.json"), "utf8"), /"pass"/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  void it("reads an empty result when the folder does not exist yet (every case then deferred)", () => {
    assert.deepEqual(readFragments(join(tmpdir(), "lane4-no-such-folder-xyz")), []);
  });
});

void describe("SYNC-002 cut proof", () => {
  const good = {
    held: true,
    heldAt: "2026-12-01T15:04:17.100Z",
    cutStart: "2026-12-01T15:04:17.200Z",
    firstMdPutCompletedBeforeCut: false,
  };
  const pass: CaseFragment = { caseId: "P3-JOP-SYNC-002", verdict: "pass", evidence: "run x" };
  void it("accepts a proof where the upload was held before the cut and none completed", () => {
    assert.equal(cutProofHolds(good), true);
    assert.doesNotThrow(() => {
      guardSync002Pass([pass], good);
    });
  });
  void it("refuses a proof where the cut came after the held upload, or an upload completed before the cut", () => {
    assert.equal(cutProofHolds({ ...good, heldAt: "2026-12-01T15:04:18.000Z" }), false);
    assert.equal(cutProofHolds({ ...good, firstMdPutCompletedBeforeCut: true }), false);
    assert.equal(cutProofHolds({ ...good, held: false }), false);
    assert.equal(cutProofHolds(undefined), false);
  });
  void it("fails closed: a SYNC-002 pass with no valid proof throws, and a fail or missing fragment does not", () => {
    assert.throws(() => {
      guardSync002Pass([pass], undefined);
    }, /cannot pass/);
    assert.doesNotThrow(() => {
      guardSync002Pass([{ ...pass, verdict: "fail" }], undefined);
    });
    assert.doesNotThrow(() => {
      guardSync002Pass([], undefined);
    });
  });
});
