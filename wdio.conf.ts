/**
 * Session configuration for the P3 Lane 0 smoke. Appium 3.9.1 with appium-uiautomator2-driver 8.7.3 is started on the
 * CI runner (scripts/ci/run-smoke.sh). The spec opens its WebDriver session with webdriverio's remote() using these values.
 * No test-runner framework is added here: the spec uses node:test, which keeps the dependency set to the pinned stack.
 *
 * Every selector and coordinate has an evidence reference in docs/evidence/lane0-spike.md (run IDs and artifact names).
 */

export const APPIUM = {
  hostname: "127.0.0.1",
  port: 4723,
  path: "/",
} as const;

/** The emulator reaches the harness Nextcloud through 10.0.2.2. The runner reaches it on 127.0.0.1. */
export const NEXTCLOUD_ORIGIN_FROM_EMULATOR = "http://10.0.2.2:8080";
export const NEXTCLOUD_ORIGIN_FROM_RUNNER = "http://127.0.0.1:8080";

/** Pinned identities. Confirmed by aapt2 dump badging in run 46176424517 (artifact p3-lane0-probe-recon-46176424517). */
export const NEXTCLOUD_APP = {
  appPackage: "com.nextcloud.client",
  appActivity: "com.nmc.android.ui.LauncherActivity",
} as const;

export const JOPLIN_APP = {
  appPackage: "net.cozic.joplin",
  appActivity: "net.cozic.joplin.MainActivity",
} as const;

export function sessionCapabilities(app: { appPackage: string; appActivity: string }): Record<string, unknown> {
  return {
    platformName: "Android",
    "appium:automationName": "UiAutomator2",
    "appium:deviceName": "emulator-5554",
    "appium:appPackage": app.appPackage,
    "appium:appActivity": app.appActivity,
    "appium:noReset": true,
    "appium:newCommandTimeout": 180,
    "appium:autoGrantPermissions": true,
  };
}
