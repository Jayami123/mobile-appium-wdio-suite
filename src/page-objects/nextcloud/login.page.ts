import type { Browser } from "webdriverio";
import type { Evidence } from "../../fixtures/evidence.js";
import { currentImeId, ensureStockKeyboard, keyEvent, tap, typeByKeys, typeText } from "../../oracles/adb.js";

/**
 * Nextcloud Android login through Login Flow v2 (proven in probe rounds 3, 5, 6, 7; runs 46177496994, 46178664386,
 * 46179309207, 46179904990).
 *
 * Selector weakness, documented: the first-run buttons have resource ids, but the server address field has none, and the
 * Login Flow v2 page is a WebView whose form fields are not exposed in the UI hierarchy. Those steps use screenshot-based
 * coordinates on the 320x640 emulator. Each coordinate step is preceded by a dump and evidence capture.
 */

export const LOGIN_BUTTON_RESOURCE_ID = "com.nextcloud.client:id/login";
const SERVER_FIELD_CLASS = "android.widget.EditText";

/** Screenshot coordinates (round 4, run 46178029542; round 5, run 46178664386). */
export const WEBVIEW = {
  logInButton: { x: 160, y: 626 },
  accountField: { x: 160, y: 313 },
  passwordField: { x: 160, y: 362 },
  grantAccess: { x: 160, y: 477 },
} as const;

export const WEBVIEW_TEXT = {
  loginForm: "Log in to Nextcloud",
  accountAccess: "Account access",
  connected: "Account connected",
} as const;

function pause(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Polls the page source until `needle` appears. Gives up after timeoutMs; the caller decides what to do. */
export async function waitForPageText(driver: Browser, needle: string, timeoutMs: number): Promise<string | undefined> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const source = await driver.getPageSource();
    if (source.includes(needle)) return source;
    if (Date.now() >= deadline) return undefined;
    await pause(2000);
  }
}

/** First-run screen -> Log in button (resource id) -> server address screen. */
export async function openLoginFromFirstRun(driver: Browser, ev: Evidence): Promise<void> {
  const source = await ev.capture("nc-first-run", await driver.getPageSource());
  if (!source.includes(LOGIN_BUTTON_RESOURCE_ID)) throw new Error("nextcloud: first-run login button not on screen");
  await (await driver.$(`android=new UiSelector().resourceId("${LOGIN_BUTTON_RESOURCE_ID}")`)).click();
  ev.log("tap nextcloud login button (resource id)");
  await pause(4000);
}

/** Types the server address into the first EditText on the server screen, then submits with ENTER. */
export async function enterServerAddress(driver: Browser, ev: Evidence, url: string): Promise<void> {
  await ev.capture("nc-server-screen", await driver.getPageSource());
  const field = await driver.$(`android=new UiSelector().className("${SERVER_FIELD_CLASS}").instance(0)`);
  await field.click();
  await typeText(url);
  await keyEvent(66);
  ev.log("server address entered and submitted (ENTER)");
}

/** Taps the Log in button on the Login Flow v2 page (WebView, coordinate fallback). */
export async function startLoginFlowInWebView(driver: Browser, ev: Evidence): Promise<void> {
  const source = await waitForPageText(driver, "Log in", 60_000);
  await ev.capture("nc-login-flow-page", source ?? (await driver.getPageSource()));
  await tap(WEBVIEW.logInButton.x, WEBVIEW.logInButton.y);
  ev.log("tap WebView Log in button (coordinate fallback)");
}

/**
 * Fills the account and password on the WebView login form. The password is typed in short chunks by adb and is never
 * logged: a single long input text left the field empty in CI.
 */
export async function submitCredentials(
  driver: Browser,
  ev: Evidence,
  account: string,
  password: string,
): Promise<void> {
  const form = await waitForPageText(driver, WEBVIEW_TEXT.loginForm, 60_000);
  await ev.capture("nc-login-form", form ?? (await driver.getPageSource()));
  if (form === undefined) throw new Error("nextcloud: login form did not appear");
  await tap(WEBVIEW.accountField.x, WEBVIEW.accountField.y);
  await typeText(account);
  // Evidence: which input method is active, then switch to a stock keyboard before typing into the WebView.
  const imeBefore = await currentImeId();
  const stock = await ensureStockKeyboard();
  ev.log(`input method before: ${imeBefore}; stock keyboard used: ${stock ?? "none installed"}`);
  // Move focus from the account field to the password field with TAB (no coordinate tap into the WebView).
  await keyEvent(61);
  await pause(2000);
  // Diagnostic: key events into the password field. Evidence: nc-diag-keys.
  await typeByKeys("abc");
  await pause(1500);
  await ev.capture("nc-diag-keys", await driver.getPageSource());
  // Clear the diagnostic text, then send the real value one character at a time.
  await keyEvent(123); // KEYCODE_MOVE_END
  for (let i = 0; i < 3; i += 1) await keyEvent(67); // KEYCODE_DEL
  await pause(500);
  ev.log(
    `password length ${String(password.length)}; dash count ${String(password.split("-").length - 1)}; underscore count ${String(password.split("_").length - 1)}`,
  );
  await typeByKeys(password);
  await pause(1000);
  await ev.capture("nc-password-typed", await driver.getPageSource());
  await keyEvent(66);
  ev.log(`typed account ${account} and the password by key events (value not logged), submitted with ENTER`);
}

/** Waits for the account access page and grants access. */
export async function grantAccess(driver: Browser, ev: Evidence): Promise<void> {
  const page = await waitForPageText(driver, WEBVIEW_TEXT.accountAccess, 60_000);
  await ev.capture("nc-grant-page", page ?? (await driver.getPageSource()));
  if (page === undefined) throw new Error("nextcloud: account access page did not appear");
  await tap(WEBVIEW.grantAccess.x, WEBVIEW.grantAccess.y);
  ev.log("tap Grant access (coordinate fallback)");
}

export async function assertConnected(driver: Browser, ev: Evidence): Promise<void> {
  const page = await waitForPageText(driver, WEBVIEW_TEXT.connected, 60_000);
  await ev.capture("nc-connected", page ?? (await driver.getPageSource()));
  if (page === undefined) throw new Error("nextcloud: 'Account connected' was not shown");
}
