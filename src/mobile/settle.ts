import { decide, NOT_QUIET, type QuietState } from "./interrupts.js";
import { waitReady } from "./ready.js";

/** "If this is on screen, do this." `present` must be a cheap element query. */
export interface InterruptHandler {
  readonly id: string;
  present(browser: WebdriverIO.Browser): Promise<boolean>;
  handle(browser: WebdriverIO.Browser): Promise<void>;
}

export interface SettleOptions {
  readonly what: string;
  readonly handlers: readonly InterruptHandler[];
  /** Selector of the expected screen. Omit to only clear interrupts. */
  readonly target?: string;
  /** How long the screen must stay free of interrupts. 0 before an action, about 8000 after landing. */
  readonly quietMs: number;
  readonly timeoutMs: number;
  readonly log: (line: string) => void;
}

/** Android's own permission dialog, deny only. Id suffixes from the matcher at 1c4ef45 (src/oracles/ui.ts). */
export const permissionDialog: InterruptHandler = {
  id: "system-permission",
  present: async (browser) => browser.$(DENY).isExisting(),
  handle: async (browser) => {
    await browser.$(DENY).click();
  },
};

const DENY = 'android=new UiSelector().resourceIdMatches(".*:id/permission_deny(_and_dont_ask_again)?_button")';

/**
 * Android's permission dialog, allow. Used where the feature under test needs the permission (notifications for the reminder
 * cases). The deny handler above is unchanged; a flow picks one of the two explicitly. Run 48181552372 and 48186489528: the deny
 * handler clicked "DON'T ALLOW" on the notification prompt at every launch, which left the package at importance NONE.
 */
export const permissionDialogAllow: InterruptHandler = {
  id: "system-permission-allow",
  present: async (browser) => browser.$(ALLOW).isExisting(),
  handle: async (browser) => {
    await browser.$(ALLOW).click();
  },
};

const ALLOW = 'android=new UiSelector().resourceIdMatches(".*:id/permission_allow_button")';

/**
 * Runs the handler table until the expected screen has been free of interrupts for `quietMs`.
 * Returns the ids of the interrupts that fired, in order.
 */
export async function settle(browser: WebdriverIO.Browser, options: SettleOptions): Promise<string[]> {
  const started = Date.now();
  const fired: string[] = [];
  let state: QuietState = NOT_QUIET;
  let targetSeen = false;
  await waitReady(
    browser,
    async (wait) => {
      const interrupts: InterruptHandler[] = [];
      for (const handler of options.handlers) {
        if (wait.expired()) return false;
        if (await handler.present(browser)) interrupts.push(handler);
      }
      if (wait.expired()) return false;
      const targetPresent = options.target === undefined || (await browser.$(options.target).isExisting());
      // A check that outlived the wait must not log, click or close anything any more.
      if (wait.expired()) return false;
      if (targetPresent && !targetSeen && options.target !== undefined) {
        targetSeen = true;
        options.log(`${options.what}: expected screen first seen after ${String(Date.now() - started)} ms`);
      }
      const observation = { readable: true, interrupts: interrupts.map((h) => h.id), targetPresent };
      const result = decide(observation, Date.now(), state, options.quietMs);
      state = result.state;
      if (result.decision.kind !== "handle") return result.decision.kind === "clear";
      const handler = interrupts[0];
      if (handler === undefined) return false;
      options.log(`${options.what}: interrupt ${handler.id} after ${String(Date.now() - started)} ms`);
      await handler.handle(browser);
      fired.push(handler.id);
      return false;
    },
    {
      what: options.what,
      timeoutMs: options.timeoutMs,
      onNotReady: () => {
        state = NOT_QUIET;
        options.log(`${options.what}: screen not readable (root-node stall)`);
      },
    },
  );
  return fired;
}
