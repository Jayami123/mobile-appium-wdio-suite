import type { CryptoModule } from "./vw-crypto.js";

/**
 * Request bodies for the two account routes that change the master password and the KDF (lane 3 SYNC-001). The shapes are
 * the ones the pinned Vaultwarden 1.37.5 source reads (src/api/core/accounts.rs): the legacy password body
 * (`masterPasswordHash`, `newMasterPasswordHash`, `key`) at post_password 633 to 690, and the KDF body (`masterPasswordHash`,
 * `authenticationData` and `unlockData`, each with `salt`, `kdf`, and the hash or the wrapped key) at post_kdf 766 to 790,
 * with KDFData at 85 to 94 (camelCase, `kdfIterations`). The server checks salt == the user's email. The crypto module is
 * passed in, so these builders are unit-tested with the harness crypto and small iteration counts.
 *
 * The user key is re-wrapped with the new master key (stretched), as the client does: `key` = EncString(userKey) under the
 * stretched new master key. Only the key material is computed here; nothing is sent by this module.
 */

export interface PasswordKeys {
  readonly newMasterPasswordHash: string;
  /** The user key wrapped with the stretched new master key (an EncString). */
  readonly key: string;
}

/** The new hash and the re-wrapped user key for a new password, at the given PBKDF2 iteration count. */
export function passwordKeys(
  crypto: CryptoModule,
  userKey: Buffer,
  email: string,
  newPassword: string,
  iterations: number,
): PasswordKeys {
  const masterKey = crypto.deriveMasterKey(newPassword, email, iterations);
  return {
    newMasterPasswordHash: crypto.masterPasswordAuthenticationHash(masterKey, newPassword),
    key: crypto.encryptEncString(userKey, crypto.stretchMasterKey(masterKey)),
  };
}

/** The body for POST /api/accounts/password (legacy form, accepted by the pinned server). */
export function passwordChangeBody(oldMasterPasswordHash: string, keys: PasswordKeys): Record<string, string> {
  return {
    masterPasswordHash: oldMasterPasswordHash,
    newMasterPasswordHash: keys.newMasterPasswordHash,
    key: keys.key,
  };
}

/**
 * The body for POST /api/accounts/kdf: the same password at a new iteration count. Both halves carry the same KDF, the
 * salt is the normalised email, and the hash and the wrapped key are computed under the new KDF.
 */
export function kdfChangeBody(
  crypto: CryptoModule,
  userKey: Buffer,
  email: string,
  password: string,
  oldMasterPasswordHash: string,
  iterations: number,
): Record<string, unknown> {
  const salt = crypto.normaliseEmail(email);
  const masterKey = crypto.deriveMasterKey(password, email, iterations);
  const kdf = { kdf: 0, kdfIterations: iterations };
  return {
    masterPasswordHash: oldMasterPasswordHash,
    authenticationData: {
      salt,
      kdf,
      masterPasswordAuthenticationHash: crypto.masterPasswordAuthenticationHash(masterKey, password),
    },
    unlockData: {
      salt,
      kdf,
      masterKeyWrappedUserKey: crypto.encryptEncString(userKey, crypto.stretchMasterKey(masterKey)),
    },
  };
}
