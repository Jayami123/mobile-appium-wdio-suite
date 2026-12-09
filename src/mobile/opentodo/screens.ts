import { waitReady } from "../ready.js";
import { permissionDialog, permissionDialogAllow, settle, type InterruptHandler } from "../settle.js";
import { hideKeyboardIfShown, tapOn, typeInto, type FlowStep, type TypeOptions } from "../typing.js";
import { emulatorUrl, type OpenTodoSmokeSeed } from "../../fixtures/product-seed.js";

const byId = (id: string): string => `android=new UiSelector().resourceId("${id}")`;
const button = (name: string): string => `android=new UiSelector().className("android.widget.Button").text("${name}")`;

/**
 * OpenTodo v1.11.0 selectors. The native setup screen has resource ids; the WebView exposes none, so its elements are
 * found by their exact accessible names. Evidence: run 47405274481, artifact p3-ot-smoke-47405274481, opentodo/smoke/
 * 002 (setup), 004 (sign-in form) and 007 (welcome dialog) .xml. The "Add your first task" sheet: run 47488304327,
 * artifact p3-discovery-ot-47488304327, opentodo/run/004-final.xml.
 */
export const OT = {
  address: byId("app.opentodo:id/address"),
  connect: byId("app.opentodo:id/connect"),
  /** The plain-http warning and the same button after it: run 47489363149, opentodo/run/003-connect-done.xml. */
  warning: `android=new UiSelector().resourceId("app.opentodo:id/message").textContains("isn't encrypted")`,
  connectAnyway: 'android=new UiSelector().resourceId("app.opentodo:id/connect").text("CONNECT ANYWAY")',
  email: '//android.widget.EditText[@hint="Email"]',
  password: '//android.widget.EditText[@hint="Password"]',
  signIn: button("Sign in"),
  openMenu: button("Open menu"),
  welcome: 'android=new UiSelector().className("android.app.Dialog").text("Thanks for installing OpenTodo")',
  firstTask: 'android=new UiSelector().className("android.app.Dialog").text("Add your first task")',
  close: button("Close"),
  /**
   * Settings path, from the v1.11.0 source and proven by run 47492949253 (artifact p3-ot-smoke-47492949253). The
   * drawer's account button is named by the user (web/src/app/SidebarFooter.tsx:42 and :52). Its menu holds "Settings"
   * (SidebarFooter.tsx:61), a MenuItem in opentodo/run/012-account-menu.xml. The page it opens is headed "Settings"
   * (web/src/app/SettingsView.tsx:133-136).
   */
  account: (userName: string): string => button(userName),
  settingsMenuItem: 'android=new UiSelector().className("android.view.MenuItem").text("Settings")',
  /** The Settings screen marker, frozen: the page header, a TextView, in opentodo/run/013-settings.xml. */
  settings: 'android=new UiSelector().className("android.widget.TextView").text("Settings")',
} as const;

const welcomeDialog: InterruptHandler = {
  id: "ot-welcome",
  present: async (browser) => browser.$(OT.welcome).isExisting(),
  handle: async (browser) => {
    await browser.$(OT.close).click();
  },
};

/** The first-run sheet ("Step 1 of 3") that opens after the welcome dialog is closed. It brings the keyboard up. */
const firstTaskSheet: InterruptHandler = {
  id: "ot-first-task",
  present: async (browser) => browser.$(OT.firstTask).isExisting(),
  handle: async (browser) => {
    await browser.$(OT.close).click();
    await hideKeyboardIfShown(browser, console.log);
  },
};

export const OT_HANDLERS: readonly InterruptHandler[] = [permissionDialog, welcomeDialog, firstTaskSheet];

/**
 * The same table with the notification prompt ALLOWED, for the reminder case (NOTIF-001). Used only by a flow that needs the
 * permission; every other flow keeps OT_HANDLERS.
 */
export const OT_HANDLERS_ALLOW_NOTIFICATIONS: readonly InterruptHandler[] = [
  permissionDialogAllow,
  welcomeDialog,
  firstTaskSheet,
];

type Common = Pick<TypeOptions, "handlers" | "log">;

const tap = (browser: WebdriverIO.Browser, common: Common, name: string, selector: string): FlowStep => ({
  name,
  run: async () => {
    await tapOn(browser, selector, { ...common, name });
    return "clicked";
  },
});

const type = (
  browser: WebdriverIO.Browser,
  common: Common,
  name: string,
  selector: string,
  value: string,
  extra: Partial<TypeOptions> = {},
): FlowStep => ({ name, run: async () => typeInto(browser, selector, value, { ...common, ...extra, name }) });

/** Server address, the first tap with its plain-http warning, and the second tap. */
export function connectSteps(browser: WebdriverIO.Browser, seed: OpenTodoSmokeSeed, common: Common): FlowStep[] {
  return [
    type(browser, common, "address", OT.address, emulatorUrl(seed.baseUrl), { timeoutMs: 60_000 }),
    {
      name: "connect-warning",
      run: async () => {
        await tapOn(browser, OT.connect, { ...common, name: "connect" });
        await waitReady(
          browser,
          async () => (await browser.$(OT.warning).isExisting()) && browser.$(OT.connectAnyway).isExisting(),
          { what: "plain-http warning with CONNECT ANYWAY", timeoutMs: 45_000 },
        );
        return "warning shown, button reads CONNECT ANYWAY";
      },
    },
    tap(browser, common, "connect-anyway", OT.connectAnyway),
  ];
}

/** The seeded owner's credentials on the server's sign-in page, up to the sign-in tap. */
export function signInSteps(browser: WebdriverIO.Browser, seed: OpenTodoSmokeSeed, common: Common): FlowStep[] {
  return [
    type(browser, common, "email", OT.email, seed.ownerEmail, { timeoutMs: 60_000 }),
    type(browser, common, "password", OT.password, seed.ownerPassword, { secret: true }),
    tap(browser, common, "sign-in", OT.signIn),
  ];
}

/** From the first screen after sign-in: clear the first-run overlays, then the one path to Settings. */
export function settingsSteps(browser: WebdriverIO.Browser, seed: OpenTodoSmokeSeed, common: Common): FlowStep[] {
  return [
    {
      name: "task-list",
      run: async () => {
        const fired = await settle(browser, {
          ...common,
          what: "task list",
          target: OT.openMenu,
          quietMs: 8000,
          timeoutMs: 90_000,
        });
        await hideKeyboardIfShown(browser, common.log);
        return `overlays cleared: ${fired.join(", ") || "none"}`;
      },
    },
    tap(browser, common, "open-menu", OT.openMenu),
    tap(browser, common, "account-menu", OT.account(seed.ownerName)),
    {
      name: "settings",
      run: async () => {
        await tapOn(browser, OT.settingsMenuItem, { ...common, name: "settings menu item" });
        await settle(browser, { ...common, what: "settings", target: OT.settings, quietMs: 3000, timeoutMs: 30_000 });
        return "Settings page shown";
      },
    },
  ];
}
