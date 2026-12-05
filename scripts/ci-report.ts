/**
 * Prints the tail of the runner log into the job log and writes the step summary. Call only after the masks are
 * exported and the secret scan has passed over the artifacts.
 * Usage: node dist/scripts/ci-report.js <lane> <exit code>
 */
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildSummary, tailLines } from "../src/mobile/ci-report.js";

function read(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

const [lane, code] = process.argv.slice(2);
if (lane === undefined || code === undefined) throw new Error("ci-report: lane and exit code are required");
const dir = join(process.cwd(), "artifacts", lane);
console.log(`::group::${lane}: last 80 lines of smoke.log`);
console.log(tailLines(read(join(dir, "smoke.log")), 80));
console.log("::endgroup::");
const summary = buildSummary({
  lane,
  exitCode: Number(code),
  actionLog: read(join(dir, "run", "actions.log")),
  artifactName: process.env["ARTIFACT_NAME"] ?? "unknown",
});
const target = process.env["GITHUB_STEP_SUMMARY"];
if (target === undefined) console.log(summary);
else appendFileSync(target, summary);
