/**
 * Gate G4 evidence: before the redaction, how many times each seeded value occurs in each artifact file. Prints file
 * paths, variable names and counts only, never a value. Usage: node dist/scripts/bw-count-secret.js <dir>; SCAN_PRODUCTS names the products.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { collectSecrets } from "../src/fixtures/harness-seed.js";
import { countSecrets } from "../src/mobile/bitwarden/occurrences.js";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const dir = process.argv[2];
if (dir === undefined) throw new Error("bw-count-secret: directory argument is required");
const products = (process.env["SCAN_PRODUCTS"] ?? "").split(",").filter((p) => p !== "");
if (products.length === 0) throw new Error("bw-count-secret: SCAN_PRODUCTS is required");
const secrets = products.flatMap((product) => collectSecrets(process.cwd(), product));
const files = walk(dir).map((file) => ({ file, bytes: readFileSync(file) }));
const counts = countSecrets(files, secrets);
for (const { file, name, count } of counts)
  console.log(`bw-count-secret: ${name} x${String(count)} in ${file} (before redaction)`);
console.log(
  `bw-count-secret: ${String(files.length)} file(s) read, ${String(counts.length)} file(s) hold a seeded value`,
);
