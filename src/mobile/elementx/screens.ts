import { permissionDialog, type InterruptHandler } from "../settle.js";
import { tapOn, typeInto, type TypingMethod } from "../typing.js";
import type { SynapseSmokeSeed } from "../../fixtures/product-seed.js";

/** Compose test tags show up as bare resource ids. */
const byId = (id: string): string => `android=new UiSelector().resourceId("${id}")`;

/**
 * Element X v26.11.1 selectors. Onboarding, server and login ids: run 47405274481, artifact p3-ex-smoke-47405274481,
 * elementx/smoke/001, 002 and 006 (.xml).
 */
export const EX = {
  signIn: byId("onboarding-sign_in"),
  server: byId("change_server-server"),
  continue: byId("login-continue"),
  username: byId("login-email_username"),
  password: byId("login-password"),
  /** Notifications prompt: run 47400560542, artifact p3-probe-ex, ui/009-attempt-https-sp11-step-1.xml. */
  notificationsTitle: 'android=new UiSelector().text("Allow notifications and never miss a message")',
  /** The "Not now" text is not clickable; this is its clickable parent in the same dump. */
  notNow: '//android.view.View[@clickable="true"][android.widget.TextView[@text="Not now"]]',
} as const;

const notificationsPrompt: InterruptHandler = {
  id: "ex-notifications",
  present: async (browser) => browser.$(EX.notificationsTitle).isExisting(),
  handle: async (browser) => {
    await browser.$(EX.notNow).click();
  },
};

export const EX_HANDLERS: readonly InterruptHandler[] = [permissionDialog, notificationsPrompt];

/** Onboarding, server address and the seeded user's credentials, up to and including the login tap. */
export async function signIn(
  browser: WebdriverIO.Browser,
  seed: SynapseSmokeSeed,
  log: (line: string) => void,
  onScreen: (name: string) => Promise<void> = () => Promise.resolve(),
): Promise<Record<string, TypingMethod>> {
  const common = { handlers: EX_HANDLERS, log };
  const methods: Record<string, TypingMethod> = {};
  await tapOn(browser, EX.signIn, { ...common, name: "sign in manually", timeoutMs: 60_000 });
  methods["server"] = await typeInto(browser, EX.server, seed.publicHttpsUrl, { ...common, name: "server" });
  await onScreen("server-typed");
  await tapOn(browser, EX.continue, { ...common, name: "server continue" });
  methods["username"] = await typeInto(browser, EX.username, seed.aliceUserId, {
    ...common,
    name: "username",
    timeoutMs: 90_000,
  });
  methods["password"] = await typeInto(browser, EX.password, seed.alicePassword, {
    ...common,
    name: "password",
    secret: true,
  });
  await onScreen("credentials-typed");
  await tapOn(browser, EX.continue, { ...common, name: "login continue" });
  return methods;
}
