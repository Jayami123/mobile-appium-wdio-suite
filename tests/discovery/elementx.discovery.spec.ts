import { browser } from "@wdio/globals";
import { readSynapseSeed } from "../../src/fixtures/product-seed.js";
import { launchFresh } from "../../src/mobile/device.js";
import { EX_HANDLERS, signInSteps } from "../../src/mobile/elementx/screens.js";
import { isNotReadyError } from "../../src/mobile/errors.js";
import { readAppIdentity } from "../../src/mobile/pins.js";
import type { InterruptHandler } from "../../src/mobile/settle.js";
import { Recorder, screenNames, sleep } from "./recorder.js";

/**
 * TEMPORARY, UNCOUNTED discovery for Element X (Phase 2). Not a smoke attempt; it asserts nothing. It signs in and
 * walks every screen after login, to find the real Chats marker. The CA is installed before the session, in onPrepare.
 */
const rec = new Recorder("elementx");

/** Published test tag, not yet seen in a v26.11.1 dump. Only recorded here, never relied on. */
const CANDIDATE = 'resource-id="home_screen-settings"';

const WALK_MS = 240_000;
/** A screen unchanged this long, with no known handler and no candidate, gets one dismiss pass. */
const UNKNOWN_AFTER_MS = 15_000;
/** The walk ends when nothing has changed for this long. */
const SETTLED_AFTER_MS = 90_000;

async function walkAfterLogin(handlers: readonly InterruptHandler[]): Promise<string> {
  const started = Date.now();
  const budget = Math.max(60_000, Math.min(WALK_MS, 600_000 - rec.elapsedMs()));
  const tried = new Set<string>();
  let lastKey = "";
  let changedAt = Date.now();
  let candidateAt: number | undefined;
  let screens = 0;
  const since = (): string => `${String(Math.round((Date.now() - started) / 1000))} s after login`;
  while (Date.now() - started < budget) {
    try {
      const source = await browser.getPageSource();
      const key = screenNames(source).join("|");
      if (key !== lastKey) {
        lastKey = key;
        changedAt = Date.now();
        screens += 1;
        await rec.snapshot(browser, `after-login-screen-${String(screens)}`, source);
      }
      if (candidateAt === undefined && source.includes(CANDIDATE)) {
        candidateAt = Date.now();
        rec.log(`candidate home_screen-settings seen ${since()}`);
      }
      let handled = false;
      for (const handler of handlers) {
        if (await handler.present(browser)) {
          await handler.handle(browser);
          handled = true;
          break;
        }
      }
      if (!handled && candidateAt === undefined && Date.now() - changedAt > UNKNOWN_AFTER_MS && !tried.has(key)) {
        tried.add(key);
        await rec.snapshot(browser, `after-login-unknown-${String(tried.size)}`, source);
        if ((await rec.dismiss(browser)) === undefined) rec.overlay("unknown-or-loading", "nothing");
      }
      if (candidateAt !== undefined && Date.now() - candidateAt > 30_000) return "candidate stable for 30 s";
      if (Date.now() - changedAt > SETTLED_AFTER_MS) return `screen unchanged for 90 s, ${since()}`;
    } catch (error) {
      if (!isNotReadyError(error)) throw error;
      rec.log(`root-node stall ${since()}`);
      await rec.stall(browser, "after-login");
    }
    await sleep(3000);
  }
  return candidateAt === undefined ? "budget used, candidate not seen" : "budget used, candidate seen";
}

describe("discovery Element X (uncounted, asserts nothing)", () => {
  it("walks from launch through sign-in to the settled screen", async () => {
    const seed = readSynapseSeed(process.cwd());
    const app = readAppIdentity(process.cwd(), "elementx");
    const handlers = rec.watch(EX_HANDLERS);
    await rec.step(browser, "launch", async () => {
      await launchFresh(browser, app, rec.log);
      return "launched";
    });
    for (const step of signInSteps(browser, seed, { handlers, log: rec.log })) {
      await rec.step(browser, step.name, () => step.run());
    }
    await rec.step(browser, "after-login", () => walkAfterLogin(handlers));
    await rec.snapshot(browser, "final");
    rec.finish();
  });
});
