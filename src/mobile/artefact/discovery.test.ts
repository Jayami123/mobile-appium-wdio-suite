import { strict as assert } from "node:assert";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { Discovery, withBudget } from "./discovery.js";

void describe("withBudget", () => {
  void it("passes a result through and rejects when the budget is used up", async () => {
    assert.equal(await withBudget(Promise.resolve(7), 50, "q"), 7);
    await assert.rejects(withBudget(new Promise<number>(() => undefined), 20, "slow"), /slow: budget of 0.02 s/);
  });
});

void describe("Discovery", () => {
  void it("turns a failing question into a row and keeps going", async () => {
    const dir = mkdtempSync(join(tmpdir(), "disc-"));
    try {
      const d = new Discovery(dir, () => undefined);
      await d.question("first", 100, () => Promise.reject(new Error("boom\nsecond line")));
      await d.question("second", 100, () => Promise.resolve("fine"));
      assert.deepEqual(
        d.rows.map((r) => [r.question, r.ok, r.note]),
        [
          ["first", false, "boom"],
          ["second", true, "fine"],
        ],
      );
      assert.equal((JSON.parse(readFileSync(join(dir, "results.json"), "utf8")) as { rows: unknown[] }).rows.length, 2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
