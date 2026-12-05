/**
 * Replaces seeded credential values, and token-shaped strings in text files, before the fail-closed scan. Prints file
 * paths, variable names and counts only. Usage: node dist/scripts/redact-artifacts.js <dir>; SCAN_PRODUCTS names the seeded products ("none" for a lane without a backend).
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { collectSecrets } from "../src/fixtures/harness-seed.js";
import { redact, redactTokens } from "../src/oracles/redact.js";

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
// "none": a lane with no backend has no seeded values; only the token-shaped strings are replaced.
const none = products.length === 1 && products[0] === "none";
const secrets = none ? [] : products.flatMap((product) => collectSecrets(process.cwd(), product));
let replaced = 0;
for (const file of walk(dir)) {
  const content = readFileSync(file);
  const seeded = none ? { bytes: content, names: [] as string[] } : redact(content, secrets);
  const tokens = file.endsWith(".png") ? undefined : redactTokens(seeded.bytes.toString("utf8"));
  const count = tokens?.count ?? 0;
  if (seeded.names.length === 0 && count === 0) continue;
  writeFileSync(file, tokens !== undefined && count > 0 ? tokens.text : seeded.bytes);
  replaced += 1;
  const names = [...seeded.names, ...(count > 0 ? [`${String(count)} token(s)`] : [])];
  console.log(`redact-artifacts: ${names.join(",")} replaced in ${file}`);
}
console.log(`redact-artifacts: ${String(replaced)} file(s) changed`);
