import { permissionDialog, type InterruptHandler } from "../settle.js";
import { tapOn, type FlowStep } from "../typing.js";
import { typeValue } from "./typing.js";
import type { VaultwardenSmokeSeed } from "../../fixtures/product-seed.js";

/** Compose test tags show up as bare resource ids (no package prefix), as in the Element X lane. */
const byId = (id: string): string => `android=new UiSelector().resourceId("${id}")`;

/**
 * Bitwarden Android 2026.11.1 selectors, frozen from real dumps only. Run 47566326293 (uncounted discovery), artifact
 * p3-bw-discovery-47566326293, -47567332833 and -47568927097 (the third reached the vault list), files under bitwarden/run/.
 * The ids below are from those dumps; the discovery code that produced them was removed from the PR (it stays in history).
 */
export const BW = {
  /** Welcome carousel ("1 of 4"): 002-walk-01.xml. The tag sits on the clickable View; the text is on a sibling. */
  welcomeLogin: byId("ChooseLoginButton"),
  /** Landing screen, "Log in to Bitwarden": 003-walk-02.xml. */
  email: byId("EmailAddressEntry"),
  regionSelector: byId("RegionSelectorDropdown"),
  continue: byId("ContinueButton"),
  /**
   * Region dialog "Logging in on", three radio rows with the same id (bitwarden.com, bitwarden.eu, Self-hosted): the row
   * is the clickable View and holds the name TextView: 004-walk-03.xml.
   */
  regionSelfHosted:
    '//android.view.View[@resource-id="AlertRadioButtonOption"][.//android.widget.TextView[@text="Self-hosted"]]',
  /**
   * Self-hosted environment screen (run 47567332833, 005-walk-04.xml): the server field and the Save control in the header bar.
   * 006-walk-05.xml shows the field holding the typed address.
   */
  serverUrl: byId("ServerUrlEntry"),
  serverSave: byId("SaveButton"),
  /** After Save the landing screen shows "Logging in on: Self-hosted" and a toast: 007-walk-06.xml. */
  regionValueSelfHosted: 'android=new UiSelector().text("Self-hosted")',
  /**
   * Master-password screen (009-walk-08.xml). The empty field reports password="false" in the dump, so no selector may rely on
   * that attribute. "Logging in as <email> on <host>" is in LoggingInAsLabel.
   */
  masterPassword: byId("MasterPasswordEntry"),
  loginWithMasterPassword: byId("LogInWithMasterPasswordButton"),
  loggingInAs: byId("LoggingInAsLabel"),
  /**
   * Vault list, empty vault, right after login (run 47568927097, 011-walk-10.xml): title "My vault", the add-item control and
   * the bottom tabs. The empty vault shows an inline "Import saved logins" card, not a dialog. The password field in the dump
   * before the tap (010-walk-09.xml) holds bullets only.
   */
  vaultTitle: 'android=new UiSelector().resourceId("PageTitleLabel").text("My vault")',
  vaultAddItem: byId("AddItemButton"),
  vaultTab: byId("VaultTab"),
  /**
   * Added for lane 1. Seen in dumps of run 47577930959 (discovery 1): the type chooser rows (011-after-add-item-tap.xml,
   * `AlertSelectionOption` Buttons, text Login), the settings entries (023), Account security (024), the Session timeout
   * dialog rows (025), Other (033), the vault list header controls (010), the two-step screen (048, 049) and the signed-out
   * landing (061); run 47612133565 (discovery 2): the two-step code field as the only EditText.
   */
  addItemTypeLogin: '//android.widget.Button[@resource-id="AlertSelectionOption"][@text="Login"]',
  settingsTab: byId("SettingsTab"),
  accountSecurity: byId("AccountSecuritySettingsButton"),
  sessionTimeoutChooser: byId("VaultTimeoutChooser"),
  sessionTimeoutImmediately:
    '//android.view.View[@resource-id="AlertRadioButtonOption"][.//android.widget.TextView[@text="Immediately"]]',
  sessionTimeoutFifteen:
    '//android.view.View[@resource-id="AlertRadioButtonOption"][.//android.widget.TextView[@text="15 minutes"]]',
  otherSettings: byId("OtherSettingsButton"),
  syncNow: byId("SyncNowButton"),
  vaultOptions: byId("HeaderBarOptionsButton"),
  twoStepCode: 'android=new UiSelector().className("android.widget.EditText").instance(0)',
  twoStepContinue: 'android=new UiSelector().description("Continue")',
  /**
   * NOT from a dump yet (source, Bitwarden Android v2026.11.1-bwpm): SaveButton (VaultAddEditScreen.kt line 372),
   * LoginUsernameEntry (VaultAddEditLoginItems.kt line 232), LoginPasswordEntry (line 283), EditItemButton (VaultItemScreen.kt
   * line 274), UnlockVaultButton (VaultUnlockScreen.kt line 334), the overflow menu item "Lock" (VaultScreen.kt lines 245 to
   * 253) and the unlock input MasterPasswordEntry (VaultUnlockTypeExtensions.kt line 34). The item name field has no tag in
   * the files read: it is the first EditText of the add-item screen. The first counted run settles each.
   */
  itemSave: byId("SaveButton"),
  itemName: 'android=new UiSelector().className("android.widget.EditText").instance(0)',
  itemUsername: byId("LoginUsernameEntry"),
  itemPassword: byId("LoginPasswordEntry"),
  itemEdit: byId("EditItemButton"),
  unlockButton: byId("UnlockVaultButton"),
  /**
   * From counted run 47613435246 (artifact p3-bw-l1-lock-47613435246, failure-logs-out-on-the-5th-wrong-attempt-*, page-source.xml):
   * the vault overflow menu is `FloatingOptionsContent` with `FloatingOptionsItem` rows whose content description is "Sync" and
   * "Lock" (no text). After Save the app shows "View login" (`PageTitleLabel`) with `CloseButton`
   * (artifact p3-bw-smoke-47613435246, failure-logs-in-*, page-source.xml). With items, the vault list shows a TYPES
   * list (`LoginFilter` with a count) and an "Introducing archive" card, not the items (p3-bw-l1-server-47613435246,
   * failure-keeps-*). A wrong rate-limit answer opens `AlertPopup` with `AlertTitleText` "An error has occurred".
   */
  overflowLock: '//android.view.View[@resource-id="FloatingOptionsItem"][.//android.view.View[@content-desc="Lock"]]',
  /** Item rows of the Logins list (p3-bw-l1-lock-47614461719, failure-stays-*, page-source.xml). */
  itemRow: byId("VaultItemCell"),
  itemRowName: byId("CipherNameLabel"),
  itemViewTitle: 'android=new UiSelector().resourceId("PageTitleLabel").text("View login")',
  closeButton: byId("CloseButton"),
  loginFilter: byId("LoginFilter"),
  alertTitle: byId("AlertTitleText"),
  alertContent: byId("AlertContentText"),
  alertOkay: byId("AcceptAlertButton"),
  /**
   * Lane 2, from discovery run 47639882473 (artifact p3-bw-l2-disc-b): the Generator tab, the item view's reveal and copy
   * controls (the item view of run 47613435246 shows `LoginViewPasswordButton` "Show" and `LoginCopyPasswordButton`), the
   * screen-capture switch and the clipboard chooser on Other (033), and the chooser's rows (`AlertRadioButtonOption`, the
   * name in `AlertRadioButtonOptionName`, like the Session timeout dialog, 025).
   */
  generatorTab: byId("GeneratorTab"),
  showPassword: byId("LoginViewPasswordButton"),
  copyPassword: byId("LoginCopyPasswordButton"),
  allowScreenCapture: byId("AllowScreenCaptureSwitch"),
  clearClipboardChooser: byId("ClearClipboardChooser"),
  clipboardTenSeconds:
    '//android.view.View[@resource-id="AlertRadioButtonOption"][.//android.widget.TextView[@text="10 seconds"]]',
  clipboardNever:
    '//android.view.View[@resource-id="AlertRadioButtonOption"][.//android.widget.TextView[@text="Never"]]',
} as const;

/** Overlays that can open over the expected screen. None has been seen yet; the table holds the system dialog only. */
export const BW_HANDLERS: readonly InterruptHandler[] = [permissionDialog];

/**
 * Welcome, server address, email, master password, up to and including the log-in tap. The password goes through the lane's
 * own typing step (`mobile: type`, never read back, never logged).
 */
export function signInSteps(
  browser: WebdriverIO.Browser,
  seed: VaultwardenSmokeSeed,
  common: { handlers: readonly InterruptHandler[]; log: (line: string) => void },
): FlowStep[] {
  const tap = (name: string, selector: string, timeoutMs?: number): FlowStep => ({
    name,
    run: async () => {
      await tapOn(browser, selector, { ...common, name, ...(timeoutMs === undefined ? {} : { timeoutMs }) });
      return "clicked";
    },
  });
  const type = (name: string, selector: string, value: string, secret: boolean): FlowStep => ({
    name,
    run: async () => {
      await typeValue(
        {
          execute: (script, args) => browser.execute(script, args),
          isKeyboardShown: () => browser.isKeyboardShown(),
          hideKeyboard: () => browser.hideKeyboard(),
        },
        {
          focus: () => tapOn(browser, selector, { ...common, name: `focus ${name}` }),
          text: () => browser.$(selector).getText(),
        },
        value,
        { name, secret, log: common.log },
      );
      return secret ? "typed (not read back)" : "typed and read back";
    },
  });
  return [
    tap("welcome-log-in", BW.welcomeLogin, 60_000),
    tap("region-selector", BW.regionSelector),
    tap("region-self-hosted", BW.regionSelfHosted),
    type("server", BW.serverUrl, seed.publicHttpsUrl, false),
    tap("server-save", BW.serverSave),
    type("email", BW.email, seed.email, false),
    tap("email-continue", BW.continue),
    type("password", BW.masterPassword, seed.masterPassword, true),
    tap("log-in", BW.loginWithMasterPassword),
  ];
}
