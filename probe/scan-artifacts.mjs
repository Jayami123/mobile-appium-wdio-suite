// Probe-only. Fails closed if any harness credential value appears in probe-output/.
// Reads the secrets in-process and prints variable names only, never values.
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const secretsFile = join("node_modules", "qa-portfolio-harness", ".harness", "nextcloud", "secrets.json");
const outDir = "probe-output";
if (!existsSync(secretsFile)) {
  console.log("scan: no harness secrets file present; nothing to scan against");
  process.exit(0);
}
const secrets = JSON.parse(readFileSync(secretsFile, "utf8"));
const values = ["dbPassword", "ownerPassword"].map((k) => secrets[k]).filter((v) => typeof v === "string" && v.length >= 8);
if (values.length === 0) {
  console.error("scan: no credential values found in the secrets file (variable names checked: dbPassword, ownerPassword)");
  process.exit(1);
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

let hits = 0;
for (const file of walk(outDir)) {
  if (statSync(file).size > 50 * 1024 * 1024) continue;
  const bytes = readFileSync(file);
  for (const v of values) {
    if (bytes.includes(Buffer.from(v))) {
      hits += 1;
      console.error(`scan: credential value found in ${file} (value not printed)`);
    }
  }
}
console.log(`scan: ${values.length} credential value(s) checked, ${hits} hit(s)`);
process.exit(hits === 0 ? 0 : 1);
