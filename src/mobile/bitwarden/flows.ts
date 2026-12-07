import { tapOn, typeInto } from "../typing.js";
import { waitReady } from "../ready.js";
import type { InterruptHandler } from "../settle.js";
import { BW, BW_HANDLERS, signInSteps } from "./screens.js";
import type { SmokeRun } from "../smoke-run.js";
import type { VaultwardenRunnerSeed } from "./seed.js";

/**
 * The UI flows of the Bitwarden lane, one function per user-visible step, built on the element API. Every wait has a limit.
 * Assertions are the callers'. A locator that is not from a dump yet is marked in screens.ts. Nothing here prints a value.
 */
export interface Flows {
  /** Fresh sign-in as `email` with the seeded master password, up to the vault list. */
  signIn(email: string, launch: () => Promise<void>, password?: string): Promise<void>;
  waitVaultList(timeoutMs?: number): Promise<void>;
  /** Add a login item through the add-item flow. The autofill prompt is dismissed with Back, never enabled. */
  createLogin(name: string, username: string, password: string): Promise<void>;
  /** Opens the add-item form for a login and fills it, without saving (the Save tap is the caller's, for the race cases). */
  fillNewLogin(name: string, username: string, password: string): Promise<void>;
  /** Taps Unlock-screen alerts away: the "Okay" of an error dialog. Returns true when one was shown. */
  dismissErrorAlert(): Promise<boolean>;
  /** Waits for the item's row: opens the Login type list first when the vault shows the TYPES list. */
  waitItemListed(name: string, timeoutMs?: number): Promise<void>;
  /** After Save the app shows "View login": waits for it and closes it, back to the vault list. */
  closeSavedItem(): Promise<void>;
  /** The vault tab, which returns to the vault root list from any sub-list. */
  backToVaultRoot(): Promise<void>;
  /** The text of the open alert, or undefined when none is shown. */
  alertText(): Promise<string | undefined>;
  lockFromOverflow(): Promise<void>;
  unlockScreenShown(): Promise<boolean>;
  waitUnlockScreen(timeoutMs?: number): Promise<void>;
  /** Types the password into the unlock field (never read back) and taps Unlock. */
  typeUnlock(password: string): Promise<void>;
  waitLoginScreen(timeoutMs?: number): Promise<void>;
  loginScreenShown(): Promise<boolean>;
  setSessionTimeout(which: "immediately" | "fifteen"): Promise<void>;
  syncNowFromSettings(): Promise<void>;
  /**
   * The Settings tab remembers its last page (run 47641127745: after Other, the tab opens Other again, where `OtherSettingsButton`
   * does not exist), so this opens Other whether the tab shows the Settings list or already shows Other.
   */
  openOtherSettings(): Promise<void>;
  /** Closes or goes back until the bottom tab bar is shown (an item view or edit screen has none), at most 4 steps. */
  leaveToTabs(): Promise<void>;
  waitItemView(timeoutMs?: number): Promise<void>;
  /** The whole page source as text, for presence and absence checks (never logged). */
  pageSource(): Promise<string>;
  /** The visible TextView texts, for the evidence file (first 20, never a secret). */
  screenTexts(): Promise<string>;
  tap(name: string, selector: string, timeoutMs?: number): Promise<void>;
  type(name: string, selector: string, value: string, secret: boolean): Promise<void>;
}

export function makeFlows(browser: WebdriverIO.Browser, run: SmokeRun, seed: VaultwardenRunnerSeed): Flows {
  const handlers: readonly InterruptHandler[] = run.watch(BW_HANDLERS);
  const common = { handlers, log: run.log };
  const tap: Flows["tap"] = async (name, selector, timeoutMs) => {
    await tapOn(browser, selector, { ...common, name, ...(timeoutMs === undefined ? {} : { timeoutMs }) });
  };
  const type: Flows["type"] = async (name, selector, value, secret) => {
    await typeInto(browser, selector, value, { ...common, name, secret, method: "mobile: type" });
  };
  const shown = async (selector: string): Promise<boolean> => {
    try {
      return await browser.$(selector).isDisplayed();
    } catch {
      return false;
    }
  };
  const wait = async (what: string, selector: string, timeoutMs: number): Promise<void> => {
    await waitReady(browser, async () => browser.$(selector).isDisplayed(), { what, timeoutMs });
  };
  const flows: Flows = {
    tap,
    type,
    pageSource: () => browser.getPageSource(),
    screenTexts: async () => {
      const views = await browser.$$('android=new UiSelector().className("android.widget.TextView")');
      const out: string[] = [];
      for (const view of views.slice(0, 20)) out.push(await view.getText());
      return out.filter((t) => t !== "").join(" | ");
    },
    signIn: async (email, launch, password) => {
      await launch();
      // The password is optional: the SYNC cases sign in again with a changed password (lane 3). Its value is typed by the
      // shared secret step and never logged, as for the seeded password.
      const masterPassword = password ?? seed.masterPassword;
      for (const step of signInSteps(browser, { ...seed, email, masterPassword }, common))
        await run.step(browser, step);
    },
    waitVaultList: (timeoutMs = 90_000) => wait("vault title", BW.vaultTitle, timeoutMs),
    fillNewLogin: async (name, username, password) => {
      await tap("add item", BW.vaultAddItem);
      await tap("item type Login", BW.addItemTypeLogin);
      // Source: VaultAddEditScreen.kt lines 546 to 550 and 277 to 278: the prompt's dismiss request is Back. Never "Okay".
      if (await shown(BW.alertOkay)) {
        await browser.back();
        run.log("autofill prompt dismissed with Back");
      }
      await type("item name", BW.itemName, name, false);
      await type("item username", BW.itemUsername, username, false);
      await type("item password", BW.itemPassword, password, true);
    },
    createLogin: async (name, username, password) => {
      await flows.fillNewLogin(name, username, password);
      await tap("item save", BW.itemSave);
      await flows.closeSavedItem();
    },
    closeSavedItem: async () => {
      await wait("View login", BW.itemViewTitle, 60_000);
      await tap("close item", BW.closeButton);
      await flows.waitVaultList(60_000);
    },
    backToVaultRoot: async () => {
      await tap("vault tab", BW.vaultTab);
      await flows.waitVaultList(30_000);
    },
    alertText: async () => {
      if (!(await shown(BW.alertTitle))) return undefined;
      return `${await browser.$(BW.alertTitle).getText()}: ${await browser.$(BW.alertContent).getText()}`;
    },
    dismissErrorAlert: async () => {
      if (!(await shown(BW.alertOkay))) return false;
      await tap("alert okay", BW.alertOkay, 10_000);
      return true;
    },
    waitItemListed: async (name, timeoutMs = 30_000) => {
      await waitReady(
        browser,
        async () => {
          if (await shown(textContains(name))) return true;
          if (await shown(BW.loginFilter)) await tap("login type list", BW.loginFilter, 10_000);
          return false;
        },
        { what: "item listed", timeoutMs },
      );
    },
    lockFromOverflow: async () => {
      await tap("vault options", BW.vaultOptions);
      await tap("lock", BW.overflowLock);
    },
    unlockScreenShown: async () => (await shown(BW.masterPassword)) && (await shown(BW.unlockButton)),
    waitUnlockScreen: async (timeoutMs = 30_000) => {
      await waitReady(browser, async () => flows.unlockScreenShown(), { what: "unlock screen", timeoutMs });
    },
    typeUnlock: async (password) => {
      // The field keeps what a failed attempt typed (run 47615338205: a correct password typed after four wrong ones was
      // appended to them, counted as a 5th failure and logged the user out), so it is cleared first.
      await browser.$(BW.masterPassword).clearValue();
      await type("unlock password", BW.masterPassword, password, true);
      await tap("unlock", BW.unlockButton);
    },
    loginScreenShown: async () => (await shown(BW.email)) && (await shown(BW.continue)),
    waitLoginScreen: async (timeoutMs = 60_000) => {
      await waitReady(browser, async () => flows.loginScreenShown(), { what: "login screen", timeoutMs });
    },
    setSessionTimeout: async (which) => {
      await tap("settings tab", BW.settingsTab);
      await tap("account security", BW.accountSecurity);
      await tap("session timeout", BW.sessionTimeoutChooser);
      await tap(which, which === "immediately" ? BW.sessionTimeoutImmediately : BW.sessionTimeoutFifteen);
      // The chooser now names the choice ("<label>. Session timeout", dump 024 shows the 15 minute form).
      const label = which === "immediately" ? "Immediately" : "15 minutes";
      await wait(
        `session timeout shows ${label}`,
        `android=new UiSelector().description(${JSON.stringify(`${label}. Session timeout`)})`,
        10_000,
      );
      await browser.back();
      await tap("vault tab", BW.vaultTab);
    },
    syncNowFromSettings: async () => {
      await flows.openOtherSettings();
      await tap("sync now", BW.syncNow);
    },
    openOtherSettings: async () => {
      await tap("settings tab", BW.settingsTab);
      if (await shown(BW.syncNow)) return;
      await tap("other settings", BW.otherSettings);
    },
    leaveToTabs: async () => {
      for (let step = 0; step < 4; step++) {
        if (await shown(BW.vaultTab)) return;
        if (await shown(BW.closeButton)) await tap("close", BW.closeButton, 10_000);
        else await browser.back();
      }
      if (!(await shown(BW.vaultTab))) throw new Error("the bottom tab bar did not come back");
    },
    waitItemView: (timeoutMs = 30_000) => wait("View login", BW.itemViewTitle, timeoutMs),
  };
  return flows;
}

export function textContains(text: string): string {
  return `android=new UiSelector().textContains(${JSON.stringify(text)})`;
}
