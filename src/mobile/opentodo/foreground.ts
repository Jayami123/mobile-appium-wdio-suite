import { shell } from "../../oracles/adb.js";
import { waitReady } from "../ready.js";

/**
 * Which package holds the focus, read from `dumpsys window`, not from page source: page source lags behind the
 * foreground window after system UI (share sheet, chooser, permission dialog, recents).
 */
export interface Focus {
  readonly pkg: string;
  readonly activity: string;
}

/** `mCurrentFocus=Window{… u0 app.opentodo/app.opentodo.MainActivity}` or the same for a `mFocusedApp` line. */
export function parseFocus(dumpsys: string): Focus | undefined {
  const m = /mCurrentFocus=Window\{[^}]*?\s([A-Za-z0-9_.]+)\/([A-Za-z0-9_.$]+)\}/.exec(dumpsys);
  if (m === null) return undefined;
  return { pkg: m[1] ?? "", activity: m[2] ?? "" };
}

/** Fail-safe: anything that is not a parsed focus of exactly this package is "not in the foreground". */
export function isForeground(focus: Focus | undefined, pkg: string): boolean {
  return focus !== undefined && focus.pkg === pkg && pkg !== "";
}

export async function readFocus(): Promise<Focus | undefined> {
  // The whole dump, filtered here: `dumpsys window windows | grep mCurrentFocus` exited 1 and made adb shell fail (run 47572533923).
  return parseFocus(await shell("dumpsys window"));
}

/** Waits (bounded) until the package holds the focus. Throws with the wait's own message otherwise. */
export async function waitForeground(browser: WebdriverIO.Browser, pkg: string, timeoutMs: number): Promise<Focus> {
  return waitReady(
    browser,
    async () => {
      const focus = await readFocus();
      return isForeground(focus, pkg) ? focus : undefined;
    },
    { what: `${pkg} holds the window focus`, timeoutMs, intervalMs: 1000 },
  );
}

/** The package that holds the focus now, or undefined when it cannot be read. */
export async function focusedPackage(): Promise<string | undefined> {
  return (await readFocus())?.pkg;
}
