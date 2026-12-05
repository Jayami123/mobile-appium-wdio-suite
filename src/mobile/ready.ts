import { isNotReadyError } from "./errors.js";

export interface ReadyOptions {
  /** Used in the timeout message. */
  readonly what: string;
  readonly timeoutMs: number;
  readonly intervalMs?: number;
  /** Called for every root-node stall, so it shows in the action log. */
  readonly onNotReady?: () => void;
}

/** What a running check can ask about its own wait. */
export interface Wait {
  /** True once the wait is over. A check that is still running then must stop acting on the screen. */
  expired(): boolean;
}

/**
 * The one tolerant wait. `condition` returns a value when the screen is ready, or undefined / false to keep waiting.
 * The UiAutomator2 root-node error counts as "not ready". Every other error ends the wait at once and is rethrown.
 *
 * The wrapping is needed because WebdriverIO 10.2.0 `waitUntil` keeps polling when its condition throws and reports
 * the error only at the timeout (pinned by ready.test.ts).
 *
 * The limit has its own timer, because WebdriverIO 10.2.0 does not time out while the first check is still running
 * (pinned by ready.test.ts). On a hung app that first check took 6.3 minutes of a 120 s wait (run 47547219586).
 */
export async function waitReady<T>(
  browser: WebdriverIO.Browser,
  condition: (wait: Wait) => Promise<T | undefined | false>,
  options: ReadyOptions,
): Promise<T> {
  const found: T[] = [];
  const fatal: unknown[] = [];
  let over = false;
  const wait: Wait = { expired: () => over };
  const timeoutMsg = `${options.what}: not ready within ${String(options.timeoutMs / 1000)} s`;
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      over = true;
      reject(new Error(timeoutMsg));
    }, options.timeoutMs);
  });
  const polling = browser.waitUntil(
    async () => {
      try {
        const result = await condition(wait);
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
      timeoutMsg,
    },
  );
  try {
    await Promise.race([polling, limit]);
  } finally {
    over = true;
    clearTimeout(timer);
  }
  if (fatal.length > 0) {
    const error = fatal[0];
    throw error instanceof Error ? error : new Error(String(error));
  }
  return found[0] as T;
}
