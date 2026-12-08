import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import {
  buildKeyRecord,
  MIN_ITERATIONS,
  passphraseKek,
  recoveryKek,
  unwrapAccountKey,
  wrapAccountKey,
} from "./key-record.js";

// The shared known-answer vectors of the browser (web/src/lib/e2ee.vectors.json): public test values, not secrets.
const VECTOR = {
  passphrase: "correct horse battery staple",
  salt: Buffer.from("101112131415161718191a1b1c1d1e1f", "hex"),
  iterations: 1000,
  accountKey: Buffer.from("404142434445464748494a4b4c4d4e4f505152535455565758595a5b5c5d5e5f", "hex"),
  wrapped: "IhPkjEwMwQjIq6ZCtz4_Qy82U3YOqmvFEdWDSV6W3c8-ToyYBwgXbA",
  recoveryRaw: Buffer.from("808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9f", "hex"),
  recoveryWrapped: "LCFihcp0aqAZBq7Cl9C3ZQbzk03iDPjbEPS6-nUmlKdywd1DzgriFw",
};

void describe("opentodo key record (the browser's vectors)", () => {
  void it("unwraps the passphrase vector to the account key", async () => {
    const kek = await passphraseKek(VECTOR.passphrase, VECTOR.salt, VECTOR.iterations);
    const key = await unwrapAccountKey(kek, Buffer.from(VECTOR.wrapped, "base64url"));
    assert.deepEqual(Buffer.from(key), VECTOR.accountKey);
  });

  void it("wraps the account key to the vector's wrapped bytes (AES-KW is deterministic)", async () => {
    const kek = await passphraseKek(VECTOR.passphrase, VECTOR.salt, VECTOR.iterations);
    const wrapped = await wrapAccountKey(kek, VECTOR.accountKey);
    assert.equal(Buffer.from(wrapped).toString("base64url"), VECTOR.wrapped);
  });

  void it("unwraps the recovery vector to the account key (HKDF, zero salt, the fixed info)", async () => {
    const kek = await recoveryKek(VECTOR.recoveryRaw);
    const key = await unwrapAccountKey(kek, Buffer.from(VECTOR.recoveryWrapped, "base64url"));
    assert.deepEqual(Buffer.from(key), VECTOR.accountKey);
  });

  void it("builds a record of the server's shape: 16-byte salt, two 40-byte wrapped keys, the iteration minimum", async () => {
    const record = await buildKeyRecord({ passphrase: "A-passphrase-of-20", recoveryRaw: randomBytes(32) });
    assert.equal(record.version, 1);
    assert.equal(record.kdf, 1);
    assert.equal(record.iterations, MIN_ITERATIONS);
    assert.equal(Buffer.from(record.salt, "base64url").length, 16);
    assert.equal(Buffer.from(record.wrappedByPassphrase, "base64url").length, 40);
    assert.equal(Buffer.from(record.wrappedByRecovery, "base64url").length, 40);
    assert.equal(/[+/=]/.test(record.salt + record.wrappedByPassphrase + record.wrappedByRecovery), false);
  });

  void it("refuses an iteration count below the server minimum and a recovery key that is not 32 bytes", async () => {
    await assert.rejects(
      buildKeyRecord({ passphrase: "x", recoveryRaw: randomBytes(32), iterations: 1000 }),
      /iterations below/,
    );
    await assert.rejects(buildKeyRecord({ passphrase: "x", recoveryRaw: randomBytes(16) }), /32 bytes/);
  });
});
