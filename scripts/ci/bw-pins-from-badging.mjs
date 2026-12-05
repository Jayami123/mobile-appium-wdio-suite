// TEMPORARY (Phase 2 discovery, removed with it). Reads the package and launch activity out of the aapt2 badging identity
// file and writes them into apps/pins.json of this CI workspace only, so the discovery run can launch the app before the
// two fields are committed. Prints the two names (they are not secrets). Usage: node bw-pins-from-badging.mjs <identity.txt>
import { readFileSync, writeFileSync } from "node:fs";

const identity = readFileSync(process.argv[2], "utf8");
const pkg = /^package: name='([^']+)'/m.exec(identity)?.[1];
const activity = /^launchable-activity: name='([^']+)'/m.exec(identity)?.[1];
if (pkg === undefined || activity === undefined) {
  console.error("bw-pins-from-badging: package or launchable-activity not found in the badging identity");
  process.exit(1);
}
const file = "apps/pins.json";
const pins = JSON.parse(readFileSync(file, "utf8"));
pins.apps.bitwarden.packageName = pkg;
pins.apps.bitwarden.launchActivity = activity;
writeFileSync(file, `${JSON.stringify(pins, null, 2)}\n`);
console.log(`bw-pins-from-badging: package ${pkg}, launch activity ${activity} (this workspace only)`);
