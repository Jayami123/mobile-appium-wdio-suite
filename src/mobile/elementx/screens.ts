// Not run in CI: Element X is blocked by PRODUCT BUG P3-EX-BUG-001 (docs/findings/P3-EX-BUG-001-element-x-main-thread-hang-after-login.md).
import { waitReady } from "../ready.js";
import { permissionDialog, settle, type InterruptHandler } from "../settle.js";
import { tapOn, typeInto, type FlowStep, type TypeOptions } from "../typing.js";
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
  /** The server field's own clear control: run 47492949253, artifact p3-ex-smoke-47492949253, run/002 (.xml). */
  serverClear: 'android=new UiSelector().description("Clear")',
  continue: byId("login-continue"),
  username: byId("login-email_username"),
  password: byId("login-password"),
  /** Notifications prompt: run 47400560542, artifact p3-probe-ex, ui/009-attempt-https-sp11-step-1.xml. */
  notificationsTitle: 'android=new UiSelector().text("Allow notifications and never miss a message")',
  /** The "Not now" text is not clickable; this is its clickable parent in the same dump and in the analytics one. */
  notNow: '//android.view.View[@clickable="true"][android.widget.TextView[@text="Not now"]]',
  /** Analytics consent: run 47489363149, artifact p3-discovery-ex-47489363149, run/010-after-login-screen-2.xml. */
  analyticsTitle: 'android=new UiSelector().text("Help improve Element X")',
  /**
   * "Error ... Reason: No distributors available" about push notifications, and its OK button: same artifact,
   * run/012-after-login-screen-3.xml.
   */
  pushErrorText:
    'android=new UiSelector().textStartsWith("An error occurred, you may not receive notifications for new messages")',
  pushErrorOk: byId("dialog-positive"),
  /** The Chats screen marker, frozen: same artifact, run/014-after-login-screen-4.xml and run/016-final.xml. */
  chats: byId("home_screen-settings"),
} as const;

const notificationsPrompt: InterruptHandler = {
  id: "ex-notifications",
  present: async (browser) => browser.$(EX.notificationsTitle).isExisting(),
  handle: async (browser) => {
    await browser.$(EX.notNow).click();
  },
};

/** Declined: the test account shares no usage data. */
const analyticsPrompt: InterruptHandler = {
  id: "ex-analytics",
  present: async (browser) => browser.$(EX.analyticsTitle).isExisting(),
  handle: async (browser) => {
    await browser.$(EX.notNow).click();
  },
};

const pushErrorDialog: InterruptHandler = {
  id: "ex-push-error",
  present: async (browser) => browser.$(EX.pushErrorText).isExisting(),
  handle: async (browser) => {
    await browser.$(EX.pushErrorOk).click();
  },
};

export const EX_HANDLERS: readonly InterruptHandler[] = [
  permissionDialog,
  notificationsPrompt,
  analyticsPrompt,
  pushErrorDialog,
];

/** Onboarding, server address and the seeded user's credentials, up to and including the login tap. */
export function signInSteps(
  browser: WebdriverIO.Browser,
  seed: SynapseSmokeSeed,
  common: Pick<TypeOptions, "handlers" | "log">,
): FlowStep[] {
  const tap = (name: string, selector: string, timeoutMs?: number): FlowStep => ({
    name,
    run: async () => {
      await tapOn(browser, selector, { ...common, name, ...(timeoutMs === undefined ? {} : { timeoutMs }) });
      return "clicked";
    },
  });
  const type = (name: string, selector: string, value: string, extra: Partial<TypeOptions> = {}): FlowStep => ({
    name,
    run: async () => typeInto(browser, selector, value, { ...common, ...extra, name }),
  });
  return [
    tap("sign-in-manually", EX.signIn, 60_000),
    // The field starts prefilled, and a clear sent 0.4 s after the screen opened left the prefill in place (run
    // 47492949253, failure capture). So: let the screen go quiet, clear with the field's button, confirm, then type.
    {
      name: "server-clear",
      run: async () => {
        await settle(browser, {
          ...common,
          what: "server screen",
          target: EX.server,
          quietMs: 8000,
          timeoutMs: 60_000,
        });
        const prefill = await waitReady(browser, async () => browser.$(EX.server).getText(), {
          what: "server field prefill",
          timeoutMs: 15_000,
        });
        await tapOn(browser, EX.serverClear, { ...common, name: "server clear" });
        await waitReady(browser, async () => (await browser.$(EX.server).getText()) !== prefill, {
          what: "server field cleared",
          timeoutMs: 15_000,
        });
        return "prefill cleared and confirmed";
      },
    },
    type("server", EX.server, seed.publicHttpsUrl),
    tap("server-continue", EX.continue),
    // Observed behaviour: `setValue` does not take on this field and `mobile: type` does (run 47489363149, artifact
    // p3-discovery-ex-47489363149, run/actions.log).
    type("username", EX.username, seed.aliceUserId, { timeoutMs: 90_000, method: "mobile: type" }),
    type("password", EX.password, seed.alicePassword, { secret: true }),
    tap("login-continue", EX.continue),
  ];
}
