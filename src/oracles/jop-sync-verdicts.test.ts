import { strict as assert } from "node:assert";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { defectVerdict, deferredVerdict, passVerdict, skipVerdict, writeVerdicts } from "./jop-sync-verdicts.js";

void describe("lane verdicts", () => {
  void it("builds each kind with its evidence", () => {
    assert.deepEqual(passVerdict("sync2", "run 1 artifact a"), {
      caseId: "sync2",
      kind: "pass",
      evidence: "run 1 artifact a",
    });
    assert.equal(defectVerdict("sync4", "run 1, run 2").kind, "expected-defect");
    assert.equal(skipVerdict("sync9", "no Doze primitive on the image").kind, "named-skip");
    assert.equal(deferredVerdict("sync8", "probe budget spent; rounds 6-10 cover it").kind, "deferred");
  });

  void it("refuses empty evidence or reason", () => {
    assert.throws(() => passVerdict("sync2", " "));
    assert.throws(() => defectVerdict("sync4", ""));
    assert.throws(() => skipVerdict("sync9", ""));
    assert.throws(() => deferredVerdict("sync8", ""));
  });

  void it("writes JSON and refuses two verdicts for one case", () => {
    const dir = mkdtempSync(join(tmpdir(), "lane4-verdicts-"));
    try {
      const path = join(dir, "verdicts.json");
      writeVerdicts(path, [passVerdict("sync1", "run x"), deferredVerdict("sync5", "budget")]);
      const parsed = JSON.parse(readFileSync(path, "utf8")) as { lane: string; verdicts: { caseId: string }[] };
      assert.equal(parsed.lane, "lane4-jop-offline-sync-conflicts");
      assert.deepEqual(
        parsed.verdicts.map((v) => v.caseId),
        ["sync1", "sync5"],
      );
      assert.throws(() => {
        writeVerdicts(path, [passVerdict("sync1", "a"), passVerdict("sync1", "b")]);
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
