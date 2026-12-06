import { browser } from "@wdio/globals";
import type { Env } from "../support.js";

/**
 * TEMPORARY (lane 2 discovery, removed before the lane 2 PR is ready). A probe never asserts: it records what it did, how long it
 * took and, on a failure, the first line of the error, then dumps the page source and goes on.
 */
export function makeProbe(env: Env): (name: string, fn: () => Promise<unknown>) => Promise<void> {
  return async (name, fn) => {
    const t0 = Date.now();
    try {
      const result = await fn();
      env.run.log(`probe ${name}: ${typeof result === "string" ? result : "ok"} (${String(Date.now() - t0)} ms)`);
    } catch (error) {
      env.run.log(
        `probe ${name}: FAILED ${error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? "") : "?"} (${String(Date.now() - t0)} ms)`,
      );
    }
    await env.run.snapshot(browser, `after-${name}`);
  };
}
