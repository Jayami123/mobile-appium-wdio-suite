import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { base32Decode, secondsLeft, totp, waitForFreshStepMs } from "./totp.js";

void describe("totp", () => {
  // RFC 6238 Appendix B, SHA-1, secret "12345678901234567890": T=59 s gives 94287082, T=1111111109 s gives 07081804.
  const key = Buffer.from("12345678901234567890", "ascii");
  void it("matches the RFC 6238 SHA-1 test vectors (8 digits)", () => {
    assert.equal(totp(key, 59_000, 8), "94287082");
    assert.equal(totp(key, 1_111_111_109_000, 8), "07081804");
    assert.equal(totp(key, 1_234_567_890_000, 8), "89005924");
  });
  void it("gives 6 digits by default, zero padded", () => {
    assert.equal(totp(key, 59_000), "287082");
    assert.equal(totp(key, 1_111_111_109_000), "081804");
  });
  void it("decodes base32 and rejects other text", () => {
    assert.equal(base32Decode("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ").toString("ascii"), "12345678901234567890");
    assert.throws(() => base32Decode("not base32!"), /not base32/);
  });
  void it("waits for the next step only when fewer than 8 s remain", () => {
    assert.equal(secondsLeft(30_000 * 5 + 1_000), 29);
    assert.equal(waitForFreshStepMs(30_000 * 5 + 1_000), 0);
    assert.equal(waitForFreshStepMs(30_000 * 5 + 21_000), 0);
    assert.ok(waitForFreshStepMs(30_000 * 5 + 25_000) >= 5_000);
  });
});
