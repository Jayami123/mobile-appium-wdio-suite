import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { isAnyQaOwned, isQaOwned, leakCheck, runPrefix, sentinel, sweep, type Row, type Store } from "./sentinel.js";

function store(rows: Row[], failOn: string[] = []): Store & { rows: Row[] } {
  const s = {
    rows,
    list: () => Promise.resolve([...s.rows]),
    remove: (id: string) => {
      if (failOn.includes(id)) return Promise.reject(new Error("boom"));
      s.rows = s.rows.filter((r) => r.id !== id);
      return Promise.resolve();
    },
  };
  return s;
}

void describe("sentinel", () => {
  void it("builds run-unique names", () => {
    assert.equal(sentinel("123", "smoke001", "name"), "p3bw-123-smoke001-name");
    assert.throws(() => runPrefix("1 2"), /alphanumeric/);
    assert.throws(() => sentinel("1", "Smoke", "name"), /lowercase/);
  });
  void it("classifies fail safe: only this run's prefix is owned", () => {
    assert.equal(isQaOwned("p3bw-123-a-name", "123"), true);
    assert.equal(isQaOwned("p3bw-1234-a-name", "123"), false);
    assert.equal(isQaOwned("p3bw-123", "123"), false);
    assert.equal(isQaOwned("", "123"), false);
    assert.equal(isQaOwned("p3bw-123-a", "bad id"), false);
    assert.equal(isAnyQaOwned("my real login"), false);
  });
  void it("sweeps only this run's rows and throws a labelled error when one cannot be deleted", async () => {
    const s = store([
      { id: "1", name: "p3bw-9-a-name" },
      { id: "2", name: "real" },
      { id: "3", name: "p3bw-9-b-name" },
    ]);
    assert.equal(await sweep(s, "9", "case"), 2);
    assert.deepEqual(
      s.rows.map((r) => r.id),
      ["2"],
    );
    const bad = store(
      [
        { id: "1", name: "p3bw-9-a" },
        { id: "2", name: "p3bw-9-b" },
      ],
      ["1"],
    );
    await assert.rejects(
      sweep(bad, "9", "idor001"),
      /^Error: CLEANUP FAILED: idor001, 1 row\(s\) could not be deleted$/,
    );
    assert.deepEqual(
      bad.rows.map((r) => r.id),
      ["1"],
    );
  });
  void it("the leak check fails on QA-owned leftovers only", async () => {
    await leakCheck(store([{ id: "1", name: "real" }]));
    await assert.rejects(
      leakCheck(store([{ id: "1", name: "p3bw-7-x-name" }])),
      /CLEANUP FAILED: job, 1 QA-owned row\(s\) left/,
    );
  });
});
