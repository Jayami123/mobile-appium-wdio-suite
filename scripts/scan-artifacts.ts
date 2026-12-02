/**
 * Fail-closed artifact scan. Run before any upload. Prints file paths and variable names only, never values.
 * Usage: node dist/scripts/scan-artifacts.js <dir>
 * SCAN_PRODUCTS: comma list of products whose seeded secrets are scanned for (default "nextcloud").
 *   "none" means the lane has no seeded secrets; the scan then prints a line and exits 0.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readHarnessSecrets } from "../src/fixtures/harness-secrets.js";
import { collectSecrets } from "../src/fixtures/harness-seed.js";
import { findSecretNames, type NamedSecret } from "../src/oracles/secret-scan.js";

const REPO_ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else out.push(path);
  }
  return out;
}

function secretsFor(product: string): NamedSecret[] {
  if (product === "nextcloud") {
    const secrets = readHarnessSecrets(process.cwd());
    return [
      { name: "OWNER_PASSWORD", value: secrets.ownerPassword },
      { name: "DB_PASSWORD", value: secrets.dbPassword },
    ];
  }
  const secrets = collectSecrets(REPO_ROOT, product);
  if (secrets.length === 0) {
    throw new Error(`scan-artifacts: no secrets found for ${product}; nothing to scan against`);
  }
  return secrets;
}

function main(): void {
  const dir = process.argv[2];
  if (dir === undefined) throw new Error("scan-artifacts: directory argument is required");
  const products = (process.env["SCAN_PRODUCTS"] ?? "nextcloud")
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p !== "");
  if (products.length === 1 && products[0] === "none") {
    console.log("scan-artifacts: no seeded products for this lane");
    return;
  }
  const named: NamedSecret[] = products.flatMap((product) => secretsFor(product));
  let hits = 0;
  let files = 0;
  for (const file of walk(dir)) {
    files += 1;
    for (const name of findSecretNames(new Uint8Array(readFileSync(file)), named)) {
      hits += 1;
      console.error(`scan-artifacts: ${name} found in ${file}`);
    }
  }
  console.log(`scan-artifacts: ${String(files)} file(s) scanned, ${String(hits)} hit(s)`);
  if (hits > 0) process.exitCode = 1;
}

main();
