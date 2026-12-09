import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { opsOnField, parseSyncPull } from "./sync-pull.js";

const answer = {
  applied: 0,
  ops: [
    { id: "a", entity: "task", entityId: "t1", field: "title", value: "x", ts: 100, device: "phone" },
    { id: "b", entity: "task", entityId: "t1", field: "description", value: "y", ts: 120, device: "phone" },
    { id: "c", entity: "task", entityId: "t2", field: "title", value: "z", ts: 130, device: "phone" },
    { id: "d", entity: "task", entityId: "t1", field: "title", value: "w" },
  ],
  cursor: 9,
  serverTime: 1000,
  rejected: [{ id: "a", reason: "clock_skew" }, { reason: "invalid" }],
};

void describe("sync pull parser", () => {
  void it("keeps the ops with every compared field and drops the rest", () => {
    const pull = parseSyncPull(answer);
    assert.equal(pull.ops.length, 3);
    assert.equal(pull.cursor, 9);
    assert.equal(pull.serverTime, 1000);
  });

  void it("reads the rejected list and drops entries without an id or reason", () => {
    assert.deepEqual(parseSyncPull(answer).rejected, [{ id: "a", reason: "clock_skew" }]);
  });

  void it("answers an empty result for a body that is not an exchange answer", () => {
    const pull = parseSyncPull("not json");
    assert.deepEqual(pull.ops, []);
    assert.equal(pull.cursor, undefined);
    assert.equal(pull.serverTime, undefined);
  });

  void it("filters one field of one entity in server order", () => {
    const found = opsOnField(parseSyncPull(answer), "t1", "title");
    assert.deepEqual(
      found.map((o) => o.ts),
      [100],
    );
  });
});
