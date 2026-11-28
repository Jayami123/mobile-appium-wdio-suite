import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { findSecretNames, validateSecrets } from "./secret-scan.js";

const OWNER = { name: "OWNER_PASSWORD", value: "owner-secret-value-123" };
const DB = { name: "DB_PASSWORD", value: "db-secret-value-456" };

void describe("findSecretNames", () => {
  void it("reports no hits for clean bytes", () => {
    assert.deepEqual(findSecretNames(new TextEncoder().encode("nothing to see"), [OWNER, DB]), []);
  });

  void it("reports the variable name, not the value, when a secret is present", () => {
    const bytes = new TextEncoder().encode(`log line with ${OWNER.value} inside`);
    assert.deepEqual(findSecretNames(bytes, [OWNER, DB]), ["OWNER_PASSWORD"]);
  });

  void it("finds a secret inside binary content", () => {
    const prefix = Buffer.from([0, 255, 1, 2]);
    const bytes = new Uint8Array(Buffer.concat([prefix, Buffer.from(DB.value), Buffer.from([0, 9])]));
    assert.deepEqual(findSecretNames(bytes, [OWNER, DB]), ["DB_PASSWORD"]);
  });
});

void describe("validateSecrets", () => {
  void it("refuses an empty set, so a missing file cannot pass as clean", () => {
    assert.throws(() => {
      validateSecrets([]);
    }, /no credential values/);
  });

  void it("refuses a value too short to scan reliably", () => {
    assert.throws(() => {
      validateSecrets([{ name: "X", value: "short" }]);
    }, /shorter than 8/);
  });
});
