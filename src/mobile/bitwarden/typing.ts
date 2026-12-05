import { setTimeout as sleep } from "node:timers/promises";

/**
 * The Bitwarden lane's own typing step. `mobile: type` is the method that takes on Compose fields (Element X lane,
 * discovery runs of this lane). It never logs and never returns the value: the log line holds the field name and the
 * length, and every error it throws is its own text, never the driver's. A secret field is not read back.
 */

/** What the step needs from the browser, so it can be tested without a device. */
export interface TypingBrowser {
  execute(script: string, args: { text: string }): Promise<unknown>;
  isKeyboardShown(): Promise<boolean>;
  hideKeyboard(): Promise<unknown>;
}

export interface TypeTarget {
  /** Puts the focus in the field (a tap on it). */
  focus(): Promise<void>;
  /** The field's text, for a plain field. Not used for a secret one. */
  text(): Promise<string>;
}

export interface TypeOptions {
  /** Field name for the log. Never the value. */
  readonly name: string;
  readonly secret: boolean;
  readonly log: (line: string) => void;
}

export async function typeValue(
  browser: TypingBrowser,
  target: TypeTarget,
  value: string,
  options: TypeOptions,
): Promise<void> {
  try {
    await target.focus();
  } catch {
    throw new Error(`${options.name}: could not focus the field`);
  }
  try {
    await browser.execute("mobile: type", { text: value });
  } catch {
    throw new Error(`${options.name}: mobile: type failed`);
  }
  if (options.secret) {
    options.log(`${options.name}: typed with mobile: type, ${String(value.length)} characters (not read back)`);
  } else {
    await sleep(500);
    if ((await target.text()) !== value) throw new Error(`${options.name}: the field does not hold what was typed`);
    options.log(`${options.name}: typed with mobile: type, ${String(value.length)} characters, read back matches`);
  }
  if (await browser.isKeyboardShown()) {
    try {
      await browser.hideKeyboard();
      options.log("keyboard hidden");
    } catch {
      // The next tap fails by name if the keyboard is still in the way.
      options.log("hideKeyboard threw");
    }
  }
}
