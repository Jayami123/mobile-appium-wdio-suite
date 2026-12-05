import { permissionDialog, type InterruptHandler } from "../settle.js";

/** Compose test tags show up as bare resource ids (no package prefix), as in the Element X lane. */
const byId = (id: string): string => `android=new UiSelector().resourceId("${id}")`;

/**
 * Bitwarden Android 2026.11.1 selectors, frozen from real dumps only. Run 47566326293 (uncounted discovery), artifact
 * p3-bw-discovery-47566326293, files under bitwarden/run/. Screens after the region dialog have not been observed yet.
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
} as const;

/** Overlays that can open over the expected screen. None has been seen yet; the table holds the system dialog only. */
export const BW_HANDLERS: readonly InterruptHandler[] = [permissionDialog];
