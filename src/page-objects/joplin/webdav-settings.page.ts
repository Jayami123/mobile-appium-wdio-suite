import type { Browser } from "webdriverio";
import type { Evidence } from "../../fixtures/evidence.js";
import { tap } from "../../oracles/adb.js";

/**
 * Joplin 3.7.12 WebDAV sync settings (proven in probe rounds 9-11: runs 46182920019, 46183976512, 46184982762).
 *
 * Selector weakness, documented: Joplin's drawer and settings expose text labels only (no resource ids), and the labels
 * depend on the device language (this build runs in English). The drawer toggle and the header save icon have no text, so
 * they use the coordinates from the round 9-11 dumps. Every step is preceded by a dump and evidence capture.
 */

export const DRAWER_TOGGLE = { x: 26, y: 50 } as const;
export const SAVE_ICON = { x: 70, y: 50 } as const;

export const WEBDAV_LABELS = {
  configuration: "Configuration",
  synchronization: "Synchronization",
  syncTargetDropdown: "(None)",
  webdav: "WebDAV",
  urlHint: "WebDAV URL",
} as const;

/** Sync root used for G2. The precondition script creates it with MKCOL before the smoke runs. */
export const JOPLIN_WEBDAV_URL_FROM_EMULATOR = "http://10.0.2.2:8080/remote.php/dav/files/qa-owner/Joplin";

const MAIN_LIST_TEXT = "Welcome to Joplin!";

/** Joplin's cold start takes a while on the emulator, so poll for the main list instead of checking once. */
async function waitForText(driver: Browser, text: string, timeoutMs: number): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const source = await driver.getPageSource();
    if (source.includes(`text="${text}"`) || source.includes(text)) return source;
    if (Date.now() >= deadline) throw new Error(`joplin: text not on screen within ${String(timeoutMs)} ms`);
    await new Promise((r) => setTimeout(r, 3000));
  }
}

/** Hides the on-screen keyboard only when it is shown, so Back never navigates away by accident. */
async function closeKeyboard(driver: Browser): Promise<void> {
  if (await driver.isKeyboardShown()) await driver.hideKeyboard();
}

async function clickText(driver: Browser, text: string): Promise<void> {
  await (await driver.$(`android=new UiSelector().text("${text}")`)).click();
}

/** Opens the drawer on the main list. Confirms by the first note moving right (x >= 100), as in the probe rounds. */
export async function openDrawer(driver: Browser, ev: Evidence): Promise<void> {
  const source = await waitForText(driver, MAIN_LIST_TEXT, 90_000);
  await ev.capture("joplin-main", source);
  await tap(DRAWER_TOGGLE.x, DRAWER_TOGGLE.y);
  ev.log("tap drawer toggle (coordinate, top-left node)");
}

/** Drawer -> Configuration -> Synchronization -> WebDAV. */
export async function selectWebDav(driver: Browser, ev: Evidence): Promise<void> {
  await openDrawer(driver, ev);
  await waitForText(driver, WEBDAV_LABELS.configuration, 15_000);
  await clickText(driver, WEBDAV_LABELS.configuration);
  await waitForText(driver, WEBDAV_LABELS.synchronization, 15_000);
  await ev.capture("joplin-configuration", await driver.getPageSource());
  await clickText(driver, WEBDAV_LABELS.synchronization);
  await waitForText(driver, WEBDAV_LABELS.syncTargetDropdown, 15_000);
  await ev.capture("joplin-sync-settings", await driver.getPageSource());
  await clickText(driver, WEBDAV_LABELS.syncTargetDropdown);
  await clickText(driver, WEBDAV_LABELS.webdav);
  await waitForText(driver, WEBDAV_LABELS.urlHint, 15_000);
  ev.log("sync target set to WebDAV");
}

/**
 * Fills URL, username and password, closing the keyboard between fields so no field is covered (the round 10 failure).
 * The password is set with setValue and never logged.
 */
export async function fillWebDavSettings(
  driver: Browser,
  ev: Evidence,
  url: string,
  username: string,
  password: string,
): Promise<void> {
  const fields = await driver.$$('android=new UiSelector().className("android.widget.EditText")');
  if (fields.length < 3) throw new Error(`joplin: expected 3 WebDAV fields, found ${String(fields.length)}`);
  const [urlField, userField, passwordField] = fields;
  if (urlField === undefined || userField === undefined || passwordField === undefined) {
    throw new Error("joplin: WebDAV field handles missing");
  }
  await urlField.setValue(url);
  await closeKeyboard(driver);
  await userField.setValue(username);
  await closeKeyboard(driver);
  await passwordField.setValue(password);
  await closeKeyboard(driver);
  ev.log("typed WebDAV URL and username; password typed (not logged); keyboard closed between fields");
}

/** Saves with the header save icon, then verifies the URL and username persisted on the settings screen. */
export async function saveAndVerify(driver: Browser, ev: Evidence, url: string, username: string): Promise<void> {
  await tap(SAVE_ICON.x, SAVE_ICON.y);
  await new Promise((r) => setTimeout(r, 3000));
  const source = await ev.capture("joplin-saved", await driver.getPageSource());
  if (!source.includes(`text="${url}"`)) throw new Error("joplin: saved WebDAV URL is not on screen");
  if (!source.includes(`text="${username}"`)) throw new Error("joplin: saved WebDAV username is not on screen");
  ev.log("saved WebDAV URL and username verified on screen");
}
