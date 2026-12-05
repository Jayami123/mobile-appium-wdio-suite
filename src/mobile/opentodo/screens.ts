import { waitReady } from "../ready.js";
import { permissionDialog, type InterruptHandler } from "../settle.js";
import { tapOn, typeInto, type TypingMethod } from "../typing.js";
import { emulatorUrl, type OpenTodoSmokeSeed } from "../../fixtures/product-seed.js";

const byId = (id: string): string => `android=new UiSelector().resourceId("${id}")`;
const button = (name: string): string => `android=new UiSelector().className("android.widget.Button").text("${name}")`;

/**
 * OpenTodo v1.11.0 selectors. The native setup screen has resource ids; the WebView exposes none, so its elements are
 * found by their exact accessible names. Evidence: run 47405274481, artifact p3-ot-smoke-47405274481, opentodo/smoke/
 * 002 (setup), 004 (sign-in form) and 007 (welcome dialog) .xml.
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
  close: button("Close"),
} as const;

const welcomeDialog: InterruptHandler = {
  id: "ot-welcome",
  present: async (browser) => browser.$(OT.welcome).isExisting(),
  handle: async (browser) => {
    await browser.$(OT.close).click();
  },
};

export const OT_HANDLERS: readonly InterruptHandler[] = [permissionDialog, welcomeDialog];

/** Server address, the two-tap plain-http connect, and the seeded owner's credentials up to the sign-in tap. */
export async function connectAndSignIn(
  browser: WebdriverIO.Browser,
  seed: OpenTodoSmokeSeed,
  log: (line: string) => void,
  onScreen: (name: string) => Promise<void> = () => Promise.resolve(),
): Promise<Record<string, TypingMethod>> {
  const common = { handlers: OT_HANDLERS, log };
  const methods: Record<string, TypingMethod> = {};
  methods["address"] = await typeInto(browser, OT.address, emulatorUrl(seed.baseUrl), {
    ...common,
    name: "address",
    timeoutMs: 60_000,
  });
  await tapOn(browser, OT.connect, { ...common, name: "connect" });
  await waitReady(browser, async () => browser.$(OT.connectAnyway).isExisting(), {
    what: "plain-http warning",
    timeoutMs: 45_000,
  });
  await onScreen("http-warning");
  await tapOn(browser, OT.connectAnyway, { ...common, name: "connect anyway" });
  methods["email"] = await typeInto(browser, OT.email, seed.ownerEmail, {
    ...common,
    name: "email",
    timeoutMs: 60_000,
  });
  methods["password"] = await typeInto(browser, OT.password, seed.ownerPassword, {
    ...common,
    name: "password",
    secret: true,
  });
  await onScreen("credentials-typed");
  await tapOn(browser, OT.signIn, { ...common, name: "sign in" });
  return methods;
}
