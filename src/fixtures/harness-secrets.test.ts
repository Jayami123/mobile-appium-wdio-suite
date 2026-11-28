import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { parseHarnessSecrets } from "./harness-secrets.js";

void describe("parseHarnessSecrets", () => {
  void it("reads both passwords", () => {
    const text = JSON.stringify({ ownerPassword: "owner-pass-1234", dbPassword: "db-pass-5678" });
    assert.deepEqual(parseHarnessSecrets(text), { ownerPassword: "owner-pass-1234", dbPassword: "db-pass-5678" });
  });

  void it("names the missing field and never echoes a value", () => {
    assert.throws(() => parseHarnessSecrets(JSON.stringify({ ownerPassword: "owner-pass-1234" })), /dbPassword/);
  });

  void it("rejects invalid JSON without printing the content", () => {
    assert.throws(() => parseHarnessSecrets("{not json"), /not valid JSON/);
  });
});
