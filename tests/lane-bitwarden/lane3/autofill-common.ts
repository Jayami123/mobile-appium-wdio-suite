import { readFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import {
  FIXTURE_PACKAGES,
  fixtureApkPath,
  installFixtureApk,
  parseFixtureManifest,
} from "../../../src/fixtures/fixture-app.js";
import { readAppIdentity } from "../../../src/mobile/pins.js";
import { adb, shell } from "../../../src/oracles/adb.js";
import { resetAutofillService, setAutofillService } from "../../../src/oracles/autofill.js";
import { componentOf, pause, saveDump } from "./support.js";

/**
 * Shared pieces of the two autofill case specs (P3-BW-AUTOFILL-001 and -002, lane 3). The Bitwarden autofill service is bound
 * from its manifest class name (componentOf, never typed), the two fixture packages are installed from their manifest
 * entries, and the focused field's picker is read from the page source and from `dumpsys autofill`.
 *
 * Discovery evidence (CI run 47751228823, job p3-bw-l3-disc-b) is the reason for the vault states used here: with the
 * androidapp control item present, the victim package's picker named only the CONTROL item, so the lookalike item was
 * never observed alone. Each case therefore uses a vault that holds only the item under test.
 */

export const FIXTURE_DIR = join(process.cwd(), ".cache", "fixture-apks");
/** The fixture form's password field: the second EditText (LoginFormActivity.java creates username first). */
export const PASSWORD_FIELD = 'android=new UiSelector().className("android.widget.EditText").instance(1)';
export const VICTIM = FIXTURE_PACKAGES.lookalike;
export const OTHER = FIXTURE_PACKAGES.other;

/** Installs the named fixture packages from fixture-app's manifest entries (size and SHA-256 checked before install). */
export async function installFixtures(packages: readonly string[]): Promise<void> {
  const apks = parseFixtureManifest(readFileSync(join(FIXTURE_DIR, "manifest.json"), "utf8"));
  for (const pkg of packages) {
    const entry = apks.find((e) => e.packageName === pkg);
    if (entry === undefined) throw new Error(`fixture manifest has no ${pkg} (harness)`);
    await installFixtureApk(fixtureApkPath(FIXTURE_DIR, entry));
  }
}

/** Binds Bitwarden as the autofill service, from the manifest's AutofillService class name. Returns the component. */
export async function bindBitwardenAutofill(): Promise<string> {
  const service = await componentOf("service", "AutofillService");
  const component = `${readAppIdentity(process.cwd(), "bitwarden").appPackage}/${service}`;
  await setAutofillService(component);
  return component;
}

export interface Picker {
  /** The UiAutomator page source of the focused field's window (scrubbed by the caller before it is saved). */
  readonly source: string;
  /** The last NUM_DATASETS value in `dumpsys autofill` (the fill response), or undefined when none is logged. */
  readonly datasets: number | undefined;
  readonly dumpsys: string;
}

/** The sentinel names visible in a picker's page source (text or content-desc), in the order given. */
export function namesShown(source: string, names: readonly string[]): string[] {
  return names.filter((name) => source.includes(name));
}

/** The last NUM_DATASETS=<n> in a dumpsys autofill dump. */
export function datasetsIn(dumpsys: string): number | undefined {
  const all = [...dumpsys.matchAll(/NUM_DATASETS=(\d+)/g)];
  const last = all.at(-1);
  return last === undefined ? undefined : Number(last[1]);
}

/**
 * Starts a fixture form (or a form with extra arguments), focuses its password field, and reads the picker. Both fixture
 * packages are force-stopped first, so each focus is a fresh fill request.
 */
export async function focusPicker(launch: string): Promise<Picker> {
  await shell(`am force-stop ${VICTIM} ; am force-stop ${OTHER}`);
  await shell(`am start -n ${launch}`);
  await pause(2_000);
  await browser.$(PASSWORD_FIELD).click();
  await pause(4_000);
  const source = await browser.getPageSource();
  const dumpsys = (await adb(["shell", "dumpsys", "autofill"])).toString("utf8");
  return { source, datasets: datasetsIn(dumpsys), dumpsys };
}

/** Restores the autofill service to its unset value and removes the fixture packages. Never throws out of `after`. */
export async function restoreAutofill(packages: readonly string[]): Promise<string[]> {
  const notes: string[] = [];
  try {
    await resetAutofillService();
    notes.push("restore: autofill service set back to null");
  } catch (error) {
    notes.push(`restore: autofill reset failed: ${error instanceof Error ? error.message : "unknown"}`);
  }
  for (const pkg of packages) {
    await adb(["uninstall", pkg]).catch(() => undefined);
  }
  notes.push("restore: fixture packages uninstalled");
  return notes;
}

/** The pickers' dumps, scrubbed of the item password value before they are written. */
export function savePicker(dir: string, label: string, picker: Picker, scrub: readonly string[]): void {
  saveDump(dir, `${label}-source.xml`, picker.source, scrub);
  saveDump(dir, `${label}-dumpsys-autofill.txt`, picker.dumpsys, scrub);
}
