import { shell } from "../../oracles/adb.js";
import { waitReady } from "../ready.js";
import type { AppIdentity } from "../pins.js";

/**
 * Process and system-UI actions with no UI in the app (adb only). After system UI (Home, recents) the wait is on the
 * foreground package, never on page source (rule 29).
 */

/** Fail safe: true only when the reported package equals the app. An empty or odd answer is "not foreground". */
export function isForeground(reported: string | undefined, appPackage: string): boolean {
  return typeof reported === "string" && reported.trim() === appPackage;
}

/** Background kill, as the system does under memory pressure (`am kill` only kills a cached process). */
export async function killBackground(app: AppIdentity): Promise<void> {
  await shell(`am kill ${app.appPackage}`);
}

/**
 * `am kill` ends a process only when it is safe (cached, not visible), and the app needs a moment after Home to become
 * cached. So the kill is repeated every 2 s until the process is gone, within `timeoutMs`; that is waiting for the state
 * the command needs, not a retry of a failed assertion. Fail safe: a process that cannot be shown dead counts as alive.
 */
export async function killUntilDead(app: AppIdentity, timeoutMs = 20_000): Promise<boolean> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    await killBackground(app);
    if (!(await isAlive(app))) return true;
    if (Date.now() > end) return false;
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
}

export async function forceStop(app: AppIdentity): Promise<void> {
  await shell(`am force-stop ${app.appPackage}`);
}

export async function pressHome(): Promise<void> {
  await shell("input keyevent KEYCODE_HOME");
}

export async function openRecents(): Promise<void> {
  await shell("input keyevent KEYCODE_APP_SWITCH");
}

/** Starts the launcher activity without clearing data (the relaunch after a kill) and waits for the foreground package. */
export async function relaunch(
  browser: WebdriverIO.Browser,
  app: AppIdentity,
  log: (line: string) => void,
): Promise<void> {
  log(`relaunch: ${(await shell(`am start -W -n ${app.appPackage}/${app.appActivity}`)).trim()}`);
  await waitForeground(browser, app);
}

export async function waitForeground(
  browser: WebdriverIO.Browser,
  app: AppIdentity,
  timeoutMs = 60_000,
): Promise<void> {
  await waitReady(browser, async () => isForeground(await browser.getCurrentPackage(), app.appPackage), {
    what: `${app.appPackage} in the foreground`,
    timeoutMs,
  });
}

/** Waits until the app is NOT the foreground package (after Home). */
export async function waitBackground(
  browser: WebdriverIO.Browser,
  app: AppIdentity,
  timeoutMs = 30_000,
): Promise<void> {
  await waitReady(browser, async () => !isForeground(await browser.getCurrentPackage(), app.appPackage), {
    what: `${app.appPackage} left the foreground`,
    timeoutMs,
  });
}

/** Whether the app process is alive (`pidof`). Fail safe: an error counts as alive, so a kill is never assumed. */
export async function isAlive(app: AppIdentity): Promise<boolean> {
  try {
    return (await shell(`pidof ${app.appPackage}`)).trim() !== "";
  } catch {
    return true;
  }
}
