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
  /** One fixed method per field, chosen from what was observed. There is no fallback. Default `setValue`. */
  readonly method?: TypingMethod;
}

/**
 * Types with the element API, by the field's one method. Plain fields are read back and the wait fails if the text did
 * not take. Then the soft keyboard is hidden if it is up (never with Back).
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
  const method = options.method ?? "setValue";
  if (options.secret === true) {
    if (method === "setValue") {
      await field.setValue(value, { mask: true });
    } else {
      // The driver's own error can quote the text it was given, so a failure here is reported with this lane's own words.
      try {
        await field.click();
        await field.clearValue();
        await browser.execute("mobile: type", { text: value });
      } catch {
        throw new Error(`${options.name}: mobile: type failed`);
      }
    }
    options.log(`${options.name}: typed with ${method}, ${String(value.length)} characters (not read back)`);
  } else {
    if (method === "setValue") {
      await field.setValue(value);
    } else {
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
  try {
    await browser.hideKeyboard();
    log("keyboard hidden");
  } catch (error) {
    // The next wait still has to find its element, so a keyboard that is in the way fails there, by name.
    log(`hideKeyboard threw: ${error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? "") : ""}`);
  }
}

/** One named action of a lane's flow, so a runner can report step by step. */
export interface FlowStep {
  readonly name: string;
  /** Returns a short note for the log, such as the typing method. Never a value. */
  run(): Promise<string>;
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
