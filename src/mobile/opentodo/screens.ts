import { waitReady } from "../ready.js";
import { permissionDialog, type InterruptHandler } from "../settle.js";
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
  /** The same button after the plain-http warning (run 47400560542, artifact p3-probe-ot). */
  connectAnyway: 'android=new UiSelector().resourceId("app.opentodo:id/connect").text("CONNECT ANYWAY")',
  email: '//android.widget.EditText[@hint="Email"]',
  password: '//android.widget.EditText[@hint="Password"]',
  signIn: button("Sign in"),
  openMenu: button("Open menu"),
  welcome: 'android=new UiSelector().className("android.app.Dialog").text("Thanks for installing OpenTodo")',
  firstTask: 'android=new UiSelector().className("android.app.Dialog").text("Add your first task")',
  close: button("Close"),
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

/** Server address, the two-tap plain-http connect, and the seeded owner's credentials up to the sign-in tap. */
export function signInSteps(
  browser: WebdriverIO.Browser,
  seed: OpenTodoSmokeSeed,
  common: Pick<TypeOptions, "handlers" | "log">,
): FlowStep[] {
  const tap = (name: string, selector: string): FlowStep => ({
    name,
    run: async () => {
      await tapOn(browser, selector, { ...common, name });
      return "clicked";
    },
  });
  const type = (name: string, selector: string, value: string, extra: Partial<TypeOptions> = {}): FlowStep => ({
    name,
    run: async () => typeInto(browser, selector, value, { ...common, ...extra, name }),
  });
  return [
    type("address", OT.address, emulatorUrl(seed.baseUrl), { timeoutMs: 60_000 }),
    {
      name: "connect",
      run: async () => {
        await tapOn(browser, OT.connect, { ...common, name: "connect" });
        await waitReady(browser, async () => browser.$(OT.connectAnyway).isExisting(), {
          what: "plain-http warning",
          timeoutMs: 45_000,
        });
        return "plain-http warning shown";
      },
    },
    tap("connect-anyway", OT.connectAnyway),
    type("email", OT.email, seed.ownerEmail, { timeoutMs: 60_000 }),
    type("password", OT.password, seed.ownerPassword, { secret: true }),
    tap("sign-in", OT.signIn),
  ];
}
