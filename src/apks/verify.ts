import { createHash } from "node:crypto";

/** One pinned APK, as recorded in apps/pins.json. */
export interface ApkPin {
  readonly product: string;
  readonly version: string;
  readonly sourceRepo: string;
  readonly tag: string;
  readonly assetName: string;
  readonly downloadUrl: string;
  readonly size: number;
  readonly sha256: string;
  readonly githubDigest: string;
  readonly packageName: string | null;
  readonly launchActivity: string | null;
}

export type PinsFile = { readonly apps: Readonly<Record<string, ApkPin>> };

export type VerifyResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "size-mismatch" | "sha256-mismatch" | "github-digest-mismatch" };

const SHA256_HEX = /^[0-9a-f]{64}$/;

/** SHA-256 of the bytes, lowercase hex. */
export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * Pure check of a downloaded file against its pin. `actualSize` and `actualSha256` come from the bytes on disk; the
 * GitHub digest is a cross-check only. Fails closed on any mismatch, in this order: size, sha256, github digest.
 */
export function verifyAgainstPin(pin: ApkPin, actualSize: number, actualSha256: string): VerifyResult {
  if (actualSize !== pin.size) return { ok: false, reason: "size-mismatch" };
  if (actualSha256 !== pin.sha256) return { ok: false, reason: "sha256-mismatch" };
  if (pin.githubDigest !== `sha256:${pin.sha256}`) return { ok: false, reason: "github-digest-mismatch" };
  return { ok: true };
}

/** Parses and validates apps/pins.json. Throws with a message that names the field, never a value. */
export function parsePins(text: string): PinsFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("pins: file is not valid JSON");
  }
  if (typeof raw !== "object" || raw === null || !("apps" in raw)) throw new Error("pins: missing apps");
  const apps = (raw as { apps?: unknown }).apps;
  if (typeof apps !== "object" || apps === null) throw new Error("pins: apps must be an object");
  const out: Record<string, ApkPin> = {};
  for (const [key, value] of Object.entries(apps)) {
    out[key] = validatePin(key, value);
  }
  return { apps: out };
}

function validatePin(key: string, value: unknown): ApkPin {
  if (typeof value !== "object" || value === null) throw new Error(`pins: ${key} must be an object`);
  const v = value as Record<string, unknown>;
  for (const field of ["product", "version", "sourceRepo", "tag", "assetName", "downloadUrl", "githubDigest"]) {
    if (typeof v[field] !== "string" || v[field] === "")
      throw new Error(`pins: ${key}.${field} must be a non-empty string`);
  }
  if (typeof v["size"] !== "number" || !Number.isInteger(v["size"]) || v["size"] <= 0) {
    throw new Error(`pins: ${key}.size must be a positive integer`);
  }
  if (typeof v["sha256"] !== "string" || !SHA256_HEX.test(v["sha256"])) {
    throw new Error(`pins: ${key}.sha256 must be 64 lowercase hex characters`);
  }
  for (const field of ["packageName", "launchActivity"]) {
    if (v[field] !== null && typeof v[field] !== "string")
      throw new Error(`pins: ${key}.${field} must be a string or null`);
  }
  return v as unknown as ApkPin;
}
