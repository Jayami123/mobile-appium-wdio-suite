import { readFileSync } from "node:fs";
import { readSeed } from "../../fixtures/harness-seed.js";
import { parseVaultwardenSeed, type VaultwardenSmokeSeed } from "../../fixtures/product-seed.js";

/**
 * The Vaultwarden seed with the runner-side address. parseVaultwardenSeed (shared, not edited) returns the emulator's https
 * address but not `baseUrl` (the runner's, 127.0.0.1:8449). Errors name fields, never values.
 */
export interface VaultwardenRunnerSeed extends VaultwardenSmokeSeed {
  /** seed.json `baseUrl`, what the runner reaches (https, harness CA). */
  readonly runnerUrl: string;
}

export function parseRunnerSeed(seed: unknown): VaultwardenRunnerSeed {
  const base = parseVaultwardenSeed(seed);
  const runnerUrl = (seed as Record<string, unknown>)["baseUrl"];
  if (typeof runnerUrl !== "string" || runnerUrl === "") throw new Error("product seed: baseUrl is missing or empty");
  return { ...base, runnerUrl };
}

export function readRunnerSeed(repoRoot: string = process.cwd()): VaultwardenRunnerSeed {
  return parseRunnerSeed(readSeed(repoRoot, "vaultwarden"));
}

/** The harness CA file as bytes, for node:https. */
export function readCa(seed: VaultwardenRunnerSeed): Buffer {
  try {
    return readFileSync(seed.caCertPath);
  } catch {
    throw new Error("vaultwarden seed: tls.caCertPath is not readable");
  }
}
