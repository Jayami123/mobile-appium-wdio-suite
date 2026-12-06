import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { loadHarnessCrypto, loadHarnessRequests } from "./vw-crypto.js";

void describe("vw-crypto: the harness compiled adapters", () => {
  void it("loads the crypto functions the oracle needs", async () => {
    const crypto = await loadHarnessCrypto();
    for (const name of [
      "deriveMasterKey",
      "stretchMasterKey",
      "decryptEncString",
      "encryptEncString",
      "makeRegistrationKeys",
    ]) {
      assert.equal(typeof (crypto as unknown as Record<string, unknown>)[name], "function", name);
    }
  });

  void it("round trips an EncString and rejects a wrong key without naming a value", async () => {
    const crypto = await loadHarnessCrypto();
    const key = crypto.stretchMasterKey(crypto.deriveMasterKey("a-test-password", "A@P3.test", 2));
    const enc = crypto.encryptEncString(Buffer.from("p3bw-sentinel"), key);
    assert.equal(crypto.decryptEncString(enc, key).toString("utf8"), "p3bw-sentinel");
    const other = crypto.stretchMasterKey(crypto.deriveMasterKey("another-password", "a@p3.test", 2));
    assert.throws(
      () => crypto.decryptEncString(enc, other),
      (error: Error) => !error.message.includes("p3bw-sentinel"),
    );
  });

  void it("loads the request builders", async () => {
    const req = await loadHarnessRequests();
    assert.equal(req.verificationRequest("x@p3.test").path, "/identity/accounts/register/send-verification-email");
  });

  void it("fails with a clear message when the compiled file moved", async () => {
    await assert.rejects(loadHarnessCrypto("/nonexistent-root"), /compiled adapters moved or are missing/);
  });
});
