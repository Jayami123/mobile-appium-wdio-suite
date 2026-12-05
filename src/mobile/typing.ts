import { settle, type InterruptHandler } from "./settle.js";
import { waitReady } from "./ready.js";

export type TypingMethod = "setValue" | "mobile: type";

export interface TypeOptions {
  /** Field name for the log. Never the value. */
  readonly name: string;
  /** Password fields: never read back, never logged, masked in the WebdriverIO and Appium logs. */
  readonly secret?: boolean;
  readonly handlers: readonly InterruptHandler[];
  readonly log: (line: string) => void;
  readonly timeoutMs?: number;
}

/**
 * Types with the element API. Plain fields are read back; if `setValue` did not take, `mobile: type` is tried once and
 * read back too. Then the soft keyboard is hidden if it is up (never with Back).
 */
export async function typeInto(
  browser: WebdriverIO.Browser,
  selector: string,
  value: string,
  options: TypeOptions,
): Promise<TypingMethod> {
  await settle(browser, {
    what: `type ${options.name}`,
    handlers: options.handlers,
    target: selector,
    quietMs: 0,
    timeoutMs: options.timeoutMs ?? 30_000,
    log: options.log,
  });
  const field = browser.$(selector);
  await field.setValue(value, { mask: options.secret === true });
  let method: TypingMethod = "setValue";
  if (options.secret === true) {
    options.log(`${options.name}: typed with setValue, ${String(value.length)} characters (not read back)`);
  } else {
    if ((await field.getText()) !== value) {
      method = "mobile: type";
      await field.click();
      await field.clearValue();
      await browser.execute("mobile: type", { text: value });
    }
    await waitReady(browser, async () => (await browser.$(selector).getText()) === value, {
      what: `${options.name} read-back after ${method}`,
      timeoutMs: 15_000,
    });
    options.log(`${options.name}: typed with ${method}, read back matches`);
  }
  await hideKeyboardIfShown(browser, options.log);
  return method;
}

export async function hideKeyboardIfShown(browser: WebdriverIO.Browser, log: (line: string) => void): Promise<void> {
  if (!(await browser.isKeyboardShown())) return;
  await browser.hideKeyboard();
  log("keyboard hidden");
}

/** Interrupts first, then waits for the element and clicks it. */
export async function tapOn(
  browser: WebdriverIO.Browser,
  selector: string,
  options: { name: string; handlers: readonly InterruptHandler[]; log: (line: string) => void; timeoutMs?: number },
): Promise<void> {
  await settle(browser, {
    what: `tap ${options.name}`,
    handlers: options.handlers,
    target: selector,
    quietMs: 0,
    timeoutMs: options.timeoutMs ?? 30_000,
    log: options.log,
  });
  await browser.$(selector).click();
  options.log(`${options.name}: clicked`);
}
