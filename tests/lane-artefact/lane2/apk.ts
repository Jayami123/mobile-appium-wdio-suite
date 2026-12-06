import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The pinned Artefact APK on the runner (fetched by `npm run apks:fetch`, size and SHA-256 checked); the file name comes from apps/pins.json, never retyped. */
export function APK_PATH(): string {
  const pins = JSON.parse(readFileSync(join(process.cwd(), "apps", "pins.json"), "utf8")) as {
    apps: { artefact: { assetName: string } };
  };
  return join(process.cwd(), ".cache", "apks", pins.apps.artefact.assetName);
}
