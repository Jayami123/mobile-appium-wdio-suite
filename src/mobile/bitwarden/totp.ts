import { createHmac } from "node:crypto";

/**
 * RFC 6238 TOTP (HMAC-SHA1, 30 s step, 6 digits by default) with node:crypto only. The base32 key is made by the runner (the
 * server's get-authenticator answer), held in memory and never logged or written (D7).
 */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Decode(text: string): Buffer {
  const clean = text.replace(/=+$/, "").replace(/\s+/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const index = ALPHABET.indexOf(ch);
    if (index === -1) throw new Error("totp: the key is not base32");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export const TOTP_STEP_SECONDS = 30;

export function totp(key: Buffer, atMs: number, digits = 6): string {
  const counter = Math.floor(atMs / 1000 / TOTP_STEP_SECONDS);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", key).update(msg).digest();
  const offset = (mac[mac.length - 1] ?? 0) & 0x0f;
  const bin =
    (((mac[offset] ?? 0) & 0x7f) << 24) |
    (((mac[offset + 1] ?? 0) & 0xff) << 16) |
    (((mac[offset + 2] ?? 0) & 0xff) << 8) |
    ((mac[offset + 3] ?? 0) & 0xff);
  return String(bin % 10 ** digits).padStart(digits, "0");
}

/** Seconds left in the 30 s step that holds `atMs`. */
export function secondsLeft(atMs: number): number {
  return TOTP_STEP_SECONDS - ((atMs / 1000) % TOTP_STEP_SECONDS);
}

/**
 * Milliseconds to wait before typing so at least `minSeconds` remain in the step (D7: 8 s). 0 when enough remain. The wait
 * is a documented time passage (the step length, RFC 6238 section 4.2), never a wait for a screen.
 */
export function waitForFreshStepMs(atMs: number, minSeconds = 8): number {
  const left = secondsLeft(atMs);
  return left >= minSeconds ? 0 : Math.ceil(left * 1000) + 50;
}
