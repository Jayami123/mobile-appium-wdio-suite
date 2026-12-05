import { isNotReadyError } from "./errors.js";

export interface ReadyOptions {
  /** Used in the timeout message. */
  readonly what: string;
  readonly timeoutMs: number;
  readonly intervalMs?: number;
  /** Called for every root-node stall, so it shows in the action log. */
  readonly onNotReady?: () => void;
}

/**
 * The one tolerant wait. `condition` returns a value when the screen is ready, or undefined / false to keep waiting.
 * The UiAutomator2 root-node error counts as "not ready". Every other error ends the wait at once and is rethrown.
 *
 * The wrapping is needed because WebdriverIO 10.2.0 `waitUntil` keeps polling when its condition throws and reports
 * the error only at the timeout (pinned by ready.test.ts).
 */
export async function waitReady<T>(
  browser: WebdriverIO.Browser,
  condition: () => Promise<T | undefined | false>,
  options: ReadyOptions,
): Promise<T> {
  const found: T[] = [];
  const fatal: unknown[] = [];
  await browser.waitUntil(
    async () => {
      try {
        const result = await condition();
        if (result === undefined || result === false) return false;
        found.push(result);
        return true;
      } catch (error) {
        if (isNotReadyError(error)) {
          options.onNotReady?.();
          return false;
        }
        fatal.push(error);
        return true;
      }
    },
    {
      timeout: options.timeoutMs,
      interval: options.intervalMs ?? 1000,
      timeoutMsg: `${options.what}: not ready within ${String(options.timeoutMs / 1000)} s`,
    },
  );
  if (fatal.length > 0) {
    const error = fatal[0];
    throw error instanceof Error ? error : new Error(String(error));
  }
  return found[0] as T;
}
