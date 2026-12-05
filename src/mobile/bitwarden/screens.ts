import { permissionDialog, type InterruptHandler } from "../settle.js";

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
} as const;

/** Overlays that can open over the expected screen. None has been seen yet; the table holds the system dialog only. */
export const BW_HANDLERS: readonly InterruptHandler[] = [permissionDialog];
