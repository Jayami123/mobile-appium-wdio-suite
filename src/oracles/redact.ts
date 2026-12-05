import { findSecretNames, validateSecrets, type NamedSecret } from "./secret-scan.js";

/**
 * Replaces seeded credential values in an artifact file before the fail-closed scan, as a second line behind the masking
 * at the source. Reports which variables were replaced, so a leak is still seen and can be fixed.
 */
export function redact(bytes: Uint8Array, secrets: readonly NamedSecret[]): { bytes: Buffer; names: string[] } {
  validateSecrets(secrets);
  const names = findSecretNames(bytes, secrets);
  let out = Buffer.from(bytes);
  for (const secret of secrets) {
    if (!names.includes(secret.name)) continue;
    const needle = Buffer.from(secret.value, "utf8");
    const replacement = Buffer.from(`<REDACTED:${secret.name}>`, "utf8");
    const parts: Buffer[] = [];
    let from = 0;
    for (let at = out.indexOf(needle); at !== -1; at = out.indexOf(needle, from)) {
      parts.push(out.subarray(from, at), replacement);
      from = at + needle.length;
    }
    parts.push(out.subarray(from));
    out = Buffer.concat(parts);
  }
  return { bytes: out, names };
}
