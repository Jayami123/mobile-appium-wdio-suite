import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { buildOp, buildSyncBody, checkDeviceId, nextStamp, runnerDeviceId } from "./sync-ops.js";

const base = {
  id: "op-1",
  entity: "task" as const,
  entityId: "8c2a-1",
  field: "title",
  value: "x",
  ts: 1000,
  device: "p3ot-dev-run-a",
};

void describe("sync ops (docs/sync.md)", () => {
  void it("builds an op with the server's field names", () => {
    const op = buildOp(base);
    assert.deepEqual(Object.keys(op).sort(), ["device", "entity", "entityId", "field", "id", "ts", "value"]);
  });

  void it("refuses an entity id outside the server alphabet", () => {
    assert.throws(() => buildOp({ ...base, entityId: "has space" }), /alphabet/);
    assert.throws(() => buildOp({ ...base, entityId: "a".repeat(65) }), /alphabet/);
    assert.throws(() => buildOp({ ...base, entityId: "" }), /alphabet/);
  });

  void it("refuses a ts that is not a positive integer", () => {
    assert.throws(() => buildOp({ ...base, ts: 0 }), /positive integer/);
    assert.throws(() => buildOp({ ...base, ts: 1.5 }), /positive integer/);
    assert.throws(() => buildOp({ ...base, ts: -5 }), /positive integer/);
  });

  void it("refuses the reserved device prefixes, an empty id and an over-long id", () => {
    assert.throws(() => checkDeviceId("server"), /reserved/);
    assert.throws(() => checkDeviceId("server:boot"), /reserved/);
    assert.throws(() => checkDeviceId("agent:x"), /reserved/);
    assert.throws(() => checkDeviceId(""), /empty/);
    assert.throws(() => checkDeviceId("d".repeat(65)), /64 bytes/);
    assert.equal(checkDeviceId("serverless-phone"), "serverless-phone");
  });

  void it("names a runner device without a reserved prefix", () => {
    const id = runnerDeviceId("12345", "device-b", "abcd");
    assert.match(id, /^p3ot-dev-/);
    assert.ok(id.length <= 64);
  });

  void it("sends the clock_skew feature in every exchange body", () => {
    const body = buildSyncBody("p3ot-dev-x", 0, [buildOp(base)]);
    assert.ok(body.features.includes("clock_skew"));
    assert.equal(body.cursor, 0);
    assert.equal(body.ops.length, 1);
  });

  void it("moves a stamp past the last one sent, and keeps a later wall time", () => {
    assert.equal(nextStamp(5000, 4000), 5000);
    assert.equal(nextStamp(5000, 5000), 5001);
    assert.equal(nextStamp(5000, 9000), 9001);
  });
});
