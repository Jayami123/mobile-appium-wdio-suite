import { emulatorUrl } from "../../fixtures/product-seed.js";
import { launchFresh } from "../device.js";
import { readAppIdentity, type AppIdentity } from "../pins.js";
import { waitReady } from "../ready.js";
import { SmokeRun } from "../smoke-run.js";
import type { InterruptHandler } from "../settle.js";
import { scanDataDir, type DataScan } from "./data-scan.js";
import { FaultProxy, OT_PROXY_PORT } from "./fault-proxy.js";
import { OtRest, type OtSession } from "./rest.js";
import { OT, OT_HANDLERS, connectSteps, settingsSteps, signInSteps } from "./screens.js";
import { readOtSeed, smokeSeedFor, type OtRole, type OtSeed, OT_ROLES } from "./seed.js";
import { CaseCleanup, leakedTasks, runPrefix, sweepTasks } from "./sentinel.js";

/**
 * What every lane 1 spec needs: the seed, the REST client, the fault proxy the app is pointed at, one action log and
 * the pinned app identity. Specs open it in a root `before` and close it in `after`.
 */
export interface Kit {
  readonly run: SmokeRun;
  readonly seed: OtSeed;
  readonly app: AppIdentity;
  readonly rest: OtRest;
  readonly proxy: FaultProxy;
  readonly runId: string;
  readonly common: { handlers: InterruptHandler[]; log: (line: string) => void };
  /** The app's data directory on the device. */
  readonly dataDir: string;
  readonly t0: number;
}

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
export const firstLine = (error: unknown): string =>
  error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? "") : "unknown";

export async function openKit(): Promise<Kit> {
  const run = new SmokeRun("opentodo");
  const seed = readOtSeed(process.cwd());
  const app = readAppIdentity(process.cwd(), "opentodo");
  const proxy = new FaultProxy({ target: new URL(seed.baseUrl), port: OT_PROXY_PORT });
  await proxy.start();
  run.log(`kit: proxy on 127.0.0.1:${String(OT_PROXY_PORT)}, the app is told ${seed.publicUrl}`);
  return {
    run,
    seed,
    app,
    rest: new OtRest({ baseUrl: seed.baseUrl }),
    proxy,
    runId: process.env["GITHUB_RUN_ID"] ?? "local",
    common: { handlers: run.watch(OT_HANDLERS), log: run.log },
    dataDir: `/data/data/${app.appPackage}`,
    t0: Date.now(),
  };
}

/** A new cookie session of a seeded user, made by the runner. Its cookie never leaves the object. */
export function login(kit: Kit, role: OtRole): Promise<OtSession> {
  const user = kit.seed.users[role];
  return kit.rest.login(user.email, user.password);
}

/**
 * Final sweep and leak check for the run, then stops the proxy. Throws `CLEANUP FAILED` for a leftover. A user that cannot
 * sign in (still deactivated) is itself a cleanup failure.
 */
export async function closeKit(kit: Kit): Promise<void> {
  const failures: string[] = [];
  for (const role of OT_ROLES) {
    try {
      const session = await login(kit, role);
      await sweepTasks(session, kit.runId, `sweep ${role}`);
      const left = await leakedTasks(session, kit.runId);
      if (left.length > 0) failures.push(`${role}: ${String(left.length)} QA-owned task(s) left`);
    } catch (error) {
      failures.push(`${role}: ${firstLine(error)}`);
    }
  }
  await kit.proxy.stop();
  if (failures.length > 0) throw new Error(`CLEANUP FAILED: final sweep, ${failures.join("; ")}`);
}

export interface CaseContext {
  readonly prefix: string;
  readonly cleanup: CaseCleanup;
}

/**
 * One case: a run-unique prefix and an undo list. The undo list runs even when the body throws. If both fail, the error
 * keeps the body's message and names the cleanup failure.
 */
export async function withCase(kit: Kit, caseId: string, body: (c: CaseContext) => Promise<void>): Promise<void> {
  const ctx: CaseContext = { prefix: runPrefix(kit.runId, caseId), cleanup: new CaseCleanup(caseId) };
  kit.run.log(`case: ${caseId} prefix ${ctx.prefix}`);
  let failure: unknown;
  try {
    await body(ctx);
  } catch (error) {
    failure = error;
  }
  try {
    await ctx.cleanup.run();
  } catch (cleanupError) {
    if (failure === undefined) throw cleanupError;
    throw new Error(`${firstLine(failure)} | ${firstLine(cleanupError)}`, { cause: cleanupError });
  }
  if (failure !== undefined) throw failure instanceof Error ? failure : new Error(firstLine(failure));
}

/** Fresh app, pointed at the proxy, signed in as the role, task list on screen. */
export async function openApp(browser: WebdriverIO.Browser, kit: Kit, role: OtRole): Promise<void> {
  const viaProxy = smokeSeedFor(kit.seed, role, `http://127.0.0.1:${String(OT_PROXY_PORT)}`);
  kit.run.log(`openApp: ${role}, app pointed at ${emulatorUrl(viaProxy.baseUrl)}`);
  await kit.run.step(browser, {
    name: `launch-${role}`,
    run: async () => {
      await launchFresh(browser, kit.app, kit.run.log);
      return "launched";
    },
  });
  for (const step of connectSteps(browser, viaProxy, kit.common)) await kit.run.step(browser, step);
  for (const step of signInSteps(browser, viaProxy, kit.common)) await kit.run.step(browser, step);
  // settingsSteps()[0] is the smoke's task-list step: settle on "Open menu" with the first-run overlays handled.
  const taskList = settingsSteps(browser, viaProxy, kit.common)[0];
  if (taskList === undefined) throw new Error("openApp: the smoke's task-list step is missing");
  await kit.run.step(browser, taskList);
}

/** True when the page shows the sign-in form (its Email field). */
export async function signInShown(browser: WebdriverIO.Browser, timeoutMs: number, what: string): Promise<void> {
  await waitReady(browser, async () => (await browser.$(OT.email).isDisplayed()) || undefined, {
    what: `sign-in form shown (${what})`,
    timeoutMs,
  });
}

export function scanData(kit: Kit, sentinels: readonly string[]): Promise<DataScan> {
  return scanDataDir(kit.dataDir, sentinels);
}
