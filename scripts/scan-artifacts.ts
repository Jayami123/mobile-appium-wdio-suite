/**
 * Fail-closed artifact scan. Run before any upload. Prints file paths and variable names only, never values.
 * Usage: node dist/scripts/scan-artifacts.js <dir>
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { readHarnessSecrets } from "../src/fixtures/harness-secrets.js";
import { findSecretNames, type NamedSecret } from "../src/oracles/secret-scan.js";

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else out.push(path);
  }
  return out;
}

function main(): void {
  const dir = process.argv[2];
  if (dir === undefined) throw new Error("scan-artifacts: directory argument is required");
  const secrets = readHarnessSecrets(process.cwd());
  const named: NamedSecret[] = [
    { name: "OWNER_PASSWORD", value: secrets.ownerPassword },
    { name: "DB_PASSWORD", value: secrets.dbPassword },
  ];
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
