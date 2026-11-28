// Probe-only. Reads the harness Nextcloud owner password in-process, masks it, and exports it to later steps
// through GITHUB_ENV. Prints variable names only, never values.
import { readFileSync, existsSync, appendFileSync } from "node:fs";
import { join } from "node:path";

const file = join("node_modules", "qa-portfolio-harness", ".harness", "nextcloud", "secrets.json");
if (!existsSync(file)) {
  console.error("read-creds: harness secrets file not found");
  process.exit(1);
}
const secrets = JSON.parse(readFileSync(file, "utf8"));
const owner = secrets.ownerPassword;
if (typeof owner !== "string" || owner.length < 8) {
  console.error("read-creds: ownerPassword missing or too short (value not printed)");
  process.exit(1);
}
process.stdout.write(`::add-mask::${owner}\n`);
appendFileSync(process.env.GITHUB_ENV, `OWNER_PASSWORD=${owner}\n`);
console.log("read-creds: exported OWNER_PASSWORD to later steps (value masked)");
