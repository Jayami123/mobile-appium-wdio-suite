/**
 * Pure secret scanning for artifacts. Reports which credential variable matched, never the value.
 * Used before any artifact is uploaded (fail closed).
 */

export interface NamedSecret {
  /** Variable name only, for example OWNER_PASSWORD. Never the value. */
  readonly name: string;
  readonly value: string;
}

/** Minimum length accepted for a credential value. Shorter values are rejected to avoid false positives. */
export const MIN_SECRET_LENGTH = 8;

export function validateSecrets(secrets: readonly NamedSecret[]): void {
  if (secrets.length === 0) throw new Error("secret-scan: no credential values supplied");
  for (const s of secrets) {
    if (s.value.length < MIN_SECRET_LENGTH) {
      throw new Error(
        `secret-scan: ${s.name} is shorter than ${String(MIN_SECRET_LENGTH)} characters; refusing to scan`,
      );
    }
  }
}

/** Returns the names of the secrets found in `bytes`. Empty array means clean. */
export function findSecretNames(bytes: Uint8Array, secrets: readonly NamedSecret[]): string[] {
  validateSecrets(secrets);
  const haystack = Buffer.from(bytes);
  return secrets.filter((s) => haystack.includes(Buffer.from(s.value, "utf8"))).map((s) => s.name);
}
