// Not run in CI: Element X is blocked by PRODUCT BUG P3-EX-BUG-001 (docs/findings/P3-EX-BUG-001-element-x-main-thread-hang-after-login.md).
/**
 * Java thread stacks of the app under test, taken while a failure is still live. Capture only: it runs after the test
 * has already failed, never throws, and never changes the adbd user (`adb root` would restart adbd and end the session;
 * the device preparation has already done it). The per-command limits below add up to under two minutes.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { adb } from "../oracles/adb.js";

export interface ThreadSources {
  readonly run?: (args: readonly string[], timeoutMs: number) => Promise<Buffer>;
  readonly pause?: (ms: number) => Promise<unknown>;
}

const FILE = "thread-stacks.txt";
const ANR = "/data/anr";

/** An ART thread dump names the main thread like this. */
export function hasMainThread(dump: string): boolean {
  return /^"main" .*tid=/m.test(dump);
}

/** Returns the file written, or undefined when this image or this moment did not allow a dump. */
export async function captureThreadStacks(
  dir: string,
  appPackage: string,
  log: (line: string) => void,
  sources: ThreadSources = {},
): Promise<string | undefined> {
  const run = sources.run ?? adb;
  const pause = sources.pause ?? sleep;
  const text = async (args: readonly string[], timeoutMs: number): Promise<string | undefined> => {
    try {
      return (await run(args, timeoutMs)).toString("utf8");
    } catch {
      return undefined;
    }
  };
  const give = (reason: string): string | undefined => {
    log(`thread stacks: not captured, ${reason}`);
    return undefined;
  };
  const save = (dump: string, how: string): string | undefined => {
    try {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, FILE), dump, "utf8");
    } catch {
      return give("the file could not be written");
    }
    log(`thread stacks: saved with ${how}`);
    return FILE;
  };

  if (!(await text(["shell", "id"], 10_000))?.includes("uid=0")) return give("adb shell is not root");
  const pid = (await text(["shell", "pidof", appPackage], 10_000))?.trim().split(/\s+/)[0] ?? "";
  if (!/^\d+$/.test(pid)) return give("the app has no running process");

  const direct = await text(["shell", "debuggerd", "-j", pid], 45_000);
  if (direct !== undefined && hasMainThread(direct)) return save(direct, "debuggerd -j");

  const before = new Set((await text(["shell", "ls", ANR], 10_000))?.split(/\s+/) ?? []);
  if ((await text(["shell", "kill", "-3", pid], 10_000)) === undefined) return give("debuggerd and kill -3 failed");
  await pause(5_000);
  const listing = (await text(["shell", "ls", "-t", ANR], 10_000))?.split(/\s+/) ?? [];
  const fresh = listing.find((name) => /^[\w.-]+$/.test(name) && !before.has(name));
  if (fresh === undefined) return give(`kill -3 left no new file in ${ANR}`);
  const traced = await text(["shell", "cat", `${ANR}/${fresh}`], 15_000);
  if (traced === undefined || !hasMainThread(traced)) return give(`the new file in ${ANR} has no main thread`);
  return save(traced, "kill -3");
}
