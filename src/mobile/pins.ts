import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parsePins } from "../apks/verify.js";

export interface AppIdentity {
  readonly appPackage: string;
  readonly appActivity: string;
}

/** Package and launch activity from apps/pins.json (read there from aapt2 badging). Never retyped in code. */
export function readAppIdentity(repoRoot: string, key: string): AppIdentity {
  const pin = parsePins(readFileSync(join(repoRoot, "apps", "pins.json"), "utf8")).apps[key];
  if (pin === undefined) throw new Error(`pins: unknown app key ${key}`);
  if (pin.packageName === null || pin.launchActivity === null) {
    throw new Error(`pins: ${key} has no package or launch activity`);
  }
  return { appPackage: pin.packageName, appActivity: pin.launchActivity };
}
