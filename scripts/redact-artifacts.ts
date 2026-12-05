/**
 * Replaces seeded credential values in artifact files before the fail-closed scan. Prints file paths and variable names
 * only. Usage: node dist/scripts/redact-artifacts.js <dir>; SCAN_PRODUCTS names the seeded products.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { collectSecrets } from "../src/fixtures/harness-seed.js";
import { redact } from "../src/oracles/redact.js";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const dir = process.argv[2];
if (dir === undefined) throw new Error("redact-artifacts: directory argument is required");
const products = (process.env["SCAN_PRODUCTS"] ?? "").split(",").filter((p) => p !== "");
if (products.length === 0) throw new Error("redact-artifacts: SCAN_PRODUCTS is required");
const secrets = products.flatMap((product) => collectSecrets(process.cwd(), product));
let replaced = 0;
for (const file of walk(dir)) {
  const result = redact(readFileSync(file), secrets);
  if (result.names.length === 0) continue;
  writeFileSync(file, result.bytes);
  replaced += 1;
  console.log(`redact-artifacts: ${result.names.join(",")} replaced in ${file}`);
}
console.log(`redact-artifacts: ${String(replaced)} file(s) changed`);
