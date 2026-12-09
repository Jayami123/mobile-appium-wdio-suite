import { randomBytes, webcrypto } from "node:crypto";

/**
 * The version-1 encryption key record that `PUT /api/v1/encryption/keys` accepts (internal/e2ee/keys.go, crypt/crypt.go; the
 * browser's format in web/src/lib/e2ee.ts, checked by the shared vectors in e2ee.vectors.json). The account key is wrapped
 * (RFC 3394 AES-KW) under a PBKDF2-SHA-256 key of the passphrase and under an HKDF-SHA-256 key of the recovery key (zero salt,
 * info `opentodo/e2ee/recovery-kek/v1`). Base64url without padding throughout. Node's Web Crypto does the primitives; nothing
 * here is hand-rolled. The passphrase and recovery key are inputs only: this module never returns or logs them.
 */

const subtle = webcrypto.subtle;
const KDF_PBKDF2_SHA256 = 1;
const RECOVERY_INFO = "opentodo/e2ee/recovery-kek/v1";

export const MIN_ITERATIONS = 600_000;

export interface KeyRecord {
  readonly version: 1;
  readonly kdf: typeof KDF_PBKDF2_SHA256;
  readonly salt: string;
  readonly iterations: number;
  readonly wrappedByPassphrase: string;
  readonly wrappedByRecovery: string;
}

/** PBKDF2-HMAC-SHA-256 of the passphrase's bytes (ASCII passphrases need no NFC step), 256 bits. */
export async function passphraseKek(passphrase: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveBits"]);
  const bits = await subtle.deriveBits({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, key, 256);
  return new Uint8Array(bits);
}

/** HKDF-SHA-256 of the recovery key's 32 raw bytes, zero salt, the fixed info string; 256 bits. */
export async function recoveryKek(recoveryRaw: Uint8Array): Promise<Uint8Array> {
  const key = await subtle.importKey("raw", recoveryRaw, "HKDF", false, ["deriveBits"]);
  const bits = await subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: new TextEncoder().encode(RECOVERY_INFO) },
    key,
    256,
  );
  return new Uint8Array(bits);
}

/** RFC 3394 wrap of a 256-bit account key under a 256-bit KEK: 40 bytes. */
export async function wrapAccountKey(kek: Uint8Array, accountKey: Uint8Array): Promise<Uint8Array> {
  const kekKey = await subtle.importKey("raw", kek, "AES-KW", false, ["wrapKey"]);
  const target = await subtle.importKey("raw", accountKey, "AES-KW", true, ["wrapKey", "unwrapKey"]);
  return new Uint8Array(await subtle.wrapKey("raw", target, kekKey, "AES-KW"));
}

/** Reverses wrapAccountKey (the test side of the vectors). Throws when the integrity check fails. */
export async function unwrapAccountKey(kek: Uint8Array, wrapped: Uint8Array): Promise<Uint8Array> {
  const kekKey = await subtle.importKey("raw", kek, "AES-KW", false, ["unwrapKey"]);
  const key = await subtle.unwrapKey("raw", wrapped, kekKey, "AES-KW", { name: "AES-KW" }, true, [
    "wrapKey",
    "unwrapKey",
  ]);
  return new Uint8Array(await subtle.exportKey("raw", key));
}

/** A new key record for a fresh account key, wrapped under the passphrase and under the recovery key. */
export async function buildKeyRecord(input: {
  readonly passphrase: string;
  readonly recoveryRaw: Uint8Array;
  readonly accountKey?: Uint8Array;
  readonly iterations?: number;
}): Promise<KeyRecord> {
  const iterations = input.iterations ?? MIN_ITERATIONS;
  if (iterations < MIN_ITERATIONS) throw new Error("key record: iterations below the server minimum");
  if (input.recoveryRaw.length !== 32) throw new Error("key record: the recovery key must be 32 bytes");
  const salt = randomBytes(16);
  const accountKey = input.accountKey ?? randomBytes(32);
  const wrappedByPassphrase = await wrapAccountKey(await passphraseKek(input.passphrase, salt, iterations), accountKey);
  const wrappedByRecovery = await wrapAccountKey(await recoveryKek(input.recoveryRaw), accountKey);
  return {
    version: 1,
    kdf: KDF_PBKDF2_SHA256,
    salt: Buffer.from(salt).toString("base64url"),
    iterations,
    wrappedByPassphrase: Buffer.from(wrappedByPassphrase).toString("base64url"),
    wrappedByRecovery: Buffer.from(wrappedByRecovery).toString("base64url"),
  };
}
