import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MIN_SECRET_LENGTH, type NamedSecret } from "../oracles/secret-scan.js";

/**
 * Reads the seed contract written by the harness (Appendix A of the P3 spike prompt): `seed.json` and `secrets.json`
 * under `<repo>/node_modules/qa-portfolio-harness/.harness/<product>/`. Only names and counts ever reach logs.
 * `.harness/<id>/` is the state folder P4 uses, which P3 reuses (see the harness README).
 */

export const SEED_VERSION = 1;

/** Secret-looking keys. Matched against the key name only, never against the value. */
const SECRET_KEY = /password|token|secret|mac/i;

export function harnessStateDir(repoRoot: string, product: string): string {
  return join(repoRoot, "node_modules", "qa-portfolio-harness", ".harness", product);
}

/** Reads `seed.json` and checks `version` and `product`. Fails closed when the file is missing. */
export function readSeed(repoRoot: string, product: string): unknown {
  const file = join(harnessStateDir(repoRoot, product), "seed.json");
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new Error("harness seed: file not found; run the harness up step first");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("harness seed: seed.json is not valid JSON");
  }
  if (typeof raw !== "object" || raw === null) throw new Error("harness seed: seed.json is not an object");
  const record = raw as Record<string, unknown>;
  if (record["version"] !== SEED_VERSION)
    throw new Error(`harness seed: seed.json version must be ${String(SEED_VERSION)}`);
  if (record["product"] !== product) throw new Error(`harness seed: seed.json product must be ${product}`);
  return raw;
}

function readOptionalJson(path: string): unknown {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`harness seed: ${path.split(/[\\/]/).pop() ?? "file"} is not valid JSON`);
  }
}

/** Pure walk: every string leaf whose key matches the secret pattern and is long enough, named by its JSON path. */
export function secretsFromDocuments(product: string, documents: readonly unknown[]): NamedSecret[] {
  const out: NamedSecret[] = [];
  const walk = (node: unknown, path: string[]): void => {
    if (typeof node !== "object" || node === null) return;
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      const next = [...path, key];
      if (typeof value === "string") {
        if (SECRET_KEY.test(key) && value.length >= MIN_SECRET_LENGTH) {
          const name = [product, ...next].join("_").replace(/\./g, "_").toUpperCase();
          out.push({ name: name.replace(/[^A-Z0-9_]/g, "_"), value });
        }
      } else {
        walk(value, next);
      }
    }
  };
  for (const doc of documents) walk(doc, []);
  return out;
}

/**
 * Collects every seeded credential for one product: `seed.json` and, when present, `secrets.json`.
 * Names are `<PRODUCT>_<json path>` in upper case (for example SYNAPSE_USERS_ALICE_PASSWORD). Values are returned
 * only to the caller, which must mask or scan them and never print them.
 */
export function collectSecrets(repoRoot: string, product: string): NamedSecret[] {
  const seed = readSeed(repoRoot, product);
  const dir = harnessStateDir(repoRoot, product);
  const secrets = readOptionalJson(join(dir, "secrets.json"));
  const documents: unknown[] = [seed];
  if (secrets !== undefined) documents.push(secrets);
  return secretsFromDocuments(product, documents);
}
