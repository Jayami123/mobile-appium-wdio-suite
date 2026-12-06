import { join } from "node:path";
import type * as CryptoNamespace from "../../../node_modules/qa-portfolio-harness/dist/adapters/vaultwarden-crypto.js";
import type * as SeedNamespace from "../../../node_modules/qa-portfolio-harness/dist/adapters/vaultwarden-seed.js";
import { pathToFileURL } from "node:url";

/**
 * The harness's pure Vaultwarden client crypto (qa-portfolio-harness v0.6.17, src/adapters/vaultwarden-crypto.ts and
 * vaultwarden-seed.ts). The package exports only ./dist/index.js, which has no Vaultwarden function, so the compiled files are
 * loaded by path from the installed package. The source file and the compiled file sit at different depths, so the path is
 * built from the working directory (the repo root) and the types come from a type-only import. No logic is copied.
 */
type CryptoModule = typeof CryptoNamespace;
type SeedModule = typeof SeedNamespace;

export const HARNESS_ADAPTERS_DIR = ["node_modules", "qa-portfolio-harness", "dist", "adapters"] as const;

async function load<T>(repoRoot: string, file: string): Promise<T> {
  const path = join(repoRoot, ...HARNESS_ADAPTERS_DIR, file);
  try {
    return (await import(pathToFileURL(path).href)) as T;
  } catch {
    throw new Error(
      `vw-crypto: cannot load ${[...HARNESS_ADAPTERS_DIR, file].join("/")}; the harness v0.6.17 compiled adapters moved or are missing (run scripts/ci/ensure-harness-dist.sh)`,
    );
  }
}

export function loadHarnessCrypto(repoRoot: string = process.cwd()): Promise<CryptoModule> {
  return load<CryptoModule>(repoRoot, "vaultwarden-crypto.js");
}

export function loadHarnessRequests(repoRoot: string = process.cwd()): Promise<SeedModule> {
  return load<SeedModule>(repoRoot, "vaultwarden-seed.js");
}

export type { CryptoModule, SeedModule };
