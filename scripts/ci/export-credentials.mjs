// CI step. Reads the harness owner password in-process, masks it, and exports it to later steps through GITHUB_ENV.
// Prints variable names only, never values.
import { appendFileSync } from "node:fs";
import { readHarnessSecrets } from "../../dist/src/fixtures/harness-secrets.js";

const secrets = readHarnessSecrets(process.cwd());
process.stdout.write(`::add-mask::${secrets.ownerPassword}\n`);
process.stdout.write(`::add-mask::${secrets.dbPassword}\n`);
if (process.env.GITHUB_ENV === undefined) throw new Error("GITHUB_ENV is not set");
appendFileSync(process.env.GITHUB_ENV, `OWNER_PASSWORD=${secrets.ownerPassword}\nDB_PASSWORD=${secrets.dbPassword}\n`);
console.log("export-credentials: OWNER_PASSWORD and DB_PASSWORD exported to later steps (values masked)");
