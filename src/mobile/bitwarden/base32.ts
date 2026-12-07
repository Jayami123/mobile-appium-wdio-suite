import { randomBytes } from "node:crypto";

/**
 * RFC 4648 base32 (no padding), the encoding of a TOTP seed. The lane 3 cases seed a random seed on a login so the audit
 * can look for it on the screens; the seed is never printed. base32Decode in totp.ts reads the same alphabet.
 */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET.charAt((value >>> (bits - 5)) & 31);
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET.charAt((value << (5 - bits)) & 31);
  return out;
}

/** A fresh random seed of 20 bytes (160 bits, the usual TOTP size), base32 encoded. Returned to the caller only. */
export function randomTotpSeed(size = 20): string {
  return base32Encode(randomBytes(size));
}
