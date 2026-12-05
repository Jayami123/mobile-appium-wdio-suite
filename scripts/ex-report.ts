// Not run in CI: Element X is blocked by PRODUCT BUG P3-EX-BUG-001 (docs/findings/P3-EX-BUG-001-element-x-main-thread-hang-after-login.md).
/**
 * Prints into the job log how long every element search took and what the harness containers logged about the login.
 * Call only after the secret scan has passed over the artifacts.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loginLines, parseSearches, searchLine, searchSummary } from "../src/mobile/diagnostics.js";

function read(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

const dir = join(process.cwd(), "artifacts", "elementx");
const appium = read(join(dir, "appium-server.log"));
if (appium === undefined) console.log("ex-report: no Appium server log, so no search times");
else {
  const searches = parseSearches(appium);
  const lines = searches.map(searchLine);
  const summary = searchSummary(searches);
  console.log("::group::elementx: duration of each element search");
  console.log(lines.join("\n"));
  console.log("::endgroup::");
  console.log(`ex-report: ${summary}`);
  writeFileSync(join(dir, "search-times.txt"), `${[summary, ...lines].join("\n")}\n`, "utf8");
}

const diagnostics = join(dir, "diagnostics");
let files: string[] = [];
try {
  files = readdirSync(diagnostics);
} catch {
  // No diagnostics folder: the run stopped before the logs were collected.
}
if (files.length > 0) {
  console.log(
    `ex-report: load average on the emulator: ${read(join(diagnostics, "loadavg.txt"))?.trim() ?? "unknown"}`,
  );
  const containers = files.filter((file) => file.startsWith("container-"));
  if (containers.length === 0) console.log("ex-report: no container logs saved");
  for (const file of containers) {
    const hits = loginLines(read(join(diagnostics, file)) ?? "");
    console.log(`ex-report: ${file}: ${String(hits.length)} login POST line(s) in the run window`);
    for (const line of hits.slice(0, 10)) console.log(`  ${line.slice(0, 220)}`);
  }
  console.log("ex-report: a login request that was never answered may be missing from access logs");
}
