import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import { kdfChangeBody, passwordChangeBody, passwordKeys } from "./vw-account.js";
import { loadHarnessCrypto } from "./vw-crypto.js";

const EMAIL = "P3BW.Disc@p3.test";
const OLD = "p3bw-old-password-for-tests";
const NEW = "p3bw-new-password-for-tests";
// Small on purpose: the unit test checks the wiring, not the cost. The server enforces its own minimum (100000).
const ITER = 1000;

void describe("passwordKeys", () => {
  void it("wraps the same user key under the new password, and the old key does not open it", async () => {
    const crypto = await loadHarnessCrypto();
    const userKey = randomBytes(64);
    const keys = passwordKeys(crypto, userKey, EMAIL, NEW, ITER);
    const reopened = crypto.decryptEncString(
      keys.key,
      crypto.stretchMasterKey(crypto.deriveMasterKey(NEW, EMAIL, ITER)),
    );
    assert.deepEqual(reopened, userKey);
    const oldMaster = crypto.deriveMasterKey(OLD, EMAIL, ITER);
    assert.throws(() => crypto.decryptEncString(keys.key, crypto.stretchMasterKey(oldMaster)));
  });

  void it("gives a hash for the new password that differs from the old one", async () => {
    const crypto = await loadHarnessCrypto();
    const userKey = randomBytes(64);
    const newHash = passwordKeys(crypto, userKey, EMAIL, NEW, ITER).newMasterPasswordHash;
    const oldHash = crypto.masterPasswordAuthenticationHash(crypto.deriveMasterKey(OLD, EMAIL, ITER), OLD);
    assert.notEqual(newHash, oldHash);
    assert.match(newHash, /^[A-Za-z0-9+/=]+$/);
  });
});

void describe("passwordChangeBody", () => {
  void it("uses the three field names the pinned route reads", async () => {
    const crypto = await loadHarnessCrypto();
    const keys = passwordKeys(crypto, randomBytes(64), EMAIL, NEW, ITER);
    const body = passwordChangeBody("old-hash", keys);
    assert.deepEqual(Object.keys(body).sort(), ["key", "masterPasswordHash", "newMasterPasswordHash"]);
    assert.equal(body["masterPasswordHash"], "old-hash");
    assert.equal(body["newMasterPasswordHash"], keys.newMasterPasswordHash);
    assert.equal(body["key"], keys.key);
  });
});

void describe("kdfChangeBody", () => {
  void it("carries one KDF in both halves, the normalised email as salt, and a key that reopens", async () => {
    const crypto = await loadHarnessCrypto();
    const userKey = randomBytes(64);
    const body = kdfChangeBody(crypto, userKey, EMAIL, NEW, "old-hash", ITER);
    const auth = body["authenticationData"] as Record<string, unknown>;
    const unlock = body["unlockData"] as Record<string, unknown>;
    assert.equal(body["masterPasswordHash"], "old-hash");
    assert.equal(auth["salt"], crypto.normaliseEmail(EMAIL));
    assert.equal(unlock["salt"], crypto.normaliseEmail(EMAIL));
    assert.deepEqual(auth["kdf"], { kdf: 0, kdfIterations: ITER });
    assert.deepEqual(unlock["kdf"], auth["kdf"]);
    const wrapped = unlock["masterKeyWrappedUserKey"] as string;
    const reopened = crypto.decryptEncString(
      wrapped,
      crypto.stretchMasterKey(crypto.deriveMasterKey(NEW, EMAIL, ITER)),
    );
    assert.deepEqual(reopened, userKey);
  });
});
