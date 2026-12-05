import { waitReady } from "../ready.js";
import type { AppIdentity } from "../pins.js";
import type { InterruptHandler } from "../settle.js";
import { tapOn } from "../typing.js";
import { shell } from "../../oracles/adb.js";
import { AF, DOCUMENTS_UI } from "./screens.js";
import { byText } from "./nodes.js";

/** The package in the foreground, by the driver. Page source lags behind it after system UI (run 47560611823). */
export async function waitForeground(
  browser: WebdriverIO.Browser,
  pkg: string,
  what: string,
  timeoutMs: number,
): Promise<void> {
  await waitReady(browser, async () => (await browser.getCurrentPackage()) === pkg, { what, timeoutMs });
}

/** Wait limits of the picker route, in ms. The defaults sum to 54 s so that a case with its outcome wait stays under 120 s. */
export interface PickerLimits {
  readonly create: number;
  readonly openFile: number;
  readonly picker: number;
  readonly recent: number;
  readonly back: number;
}
export const PICKER_LIMITS: PickerLimits = {
  create: 10_000,
  openFile: 10_000,
  picker: 15_000,
  recent: 10_000,
  back: 15_000,
};

export interface OpenContext {
  readonly handlers: readonly InterruptHandler[];
  readonly log: (line: string) => void;
}

/**
 * The picker route of P3-AF-SMOKE-001 (F2, docs/evidence/p3-af-smoke.md), for any file name: home, `Create`, `Open file`,
 * DocumentsUI in the foreground, the file by its exact text on the first (Recent) screen, then the app in the
 * foreground again. A name that is not in Recent throws `<name> not in DocumentsUI Recent`. Wait limits: `PICKER_LIMITS`
 * (create 10, open file 10, picker foreground 12, name in Recent 10, app back 12 = 54 s).
 */
export async function openThroughPicker(
  browser: WebdriverIO.Browser,
  app: AppIdentity,
  context: OpenContext,
  fileName: string,
  limits: PickerLimits = PICKER_LIMITS,
): Promise<void> {
  await tapOn(browser, AF.create, { ...context, name: "create", timeoutMs: limits.create });
  await tapOn(browser, AF.openFile, { ...context, name: "open file", timeoutMs: limits.openFile });
  await waitForeground(browser, DOCUMENTS_UI, "DocumentsUI in the foreground", limits.picker);
  try {
    await waitReady(browser, async () => browser.$(byText(fileName)).isExisting(), {
      what: `${fileName} in DocumentsUI Recent`,
      timeoutMs: limits.recent,
    });
  } catch {
    throw new Error(`${fileName} not in DocumentsUI Recent`);
  }
  await browser.$(byText(fileName)).click();
  context.log(`picker: ${fileName} found in Recent by its exact text and clicked`);
  await waitForeground(browser, app.appPackage, "app back in the foreground", limits.back);
}

/**
 * Starts the app again without clearing its data (D15: `launchFresh` runs `pm clear`). `am start -W` on the launch
 * activity, then the package is awaited in the foreground. The first-run Welcome screen is not assumed to appear.
 */
export async function relaunchWithoutClearing(
  browser: WebdriverIO.Browser,
  app: AppIdentity,
  log: (line: string) => void,
  timeoutMs = 60_000,
): Promise<void> {
  log(`relaunch: ${(await shell(`am start -W -n ${app.appPackage}/${app.appActivity}`)).trim().replace(/\s+/g, " ")}`);
  await waitForeground(browser, app.appPackage, "app in the foreground after relaunch", timeoutMs);
}
