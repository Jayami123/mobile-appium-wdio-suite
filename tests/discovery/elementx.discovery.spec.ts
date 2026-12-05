import { browser } from "@wdio/globals";
import { readSynapseSeed } from "../../src/fixtures/product-seed.js";
import { disableImeContactsPrompt, installUserCa, launchFresh } from "../../src/mobile/device.js";
import { EX, EX_HANDLERS, signIn } from "../../src/mobile/elementx/screens.js";
import { isNotReadyError } from "../../src/mobile/errors.js";
import { readAppIdentity } from "../../src/mobile/pins.js";
import { Recorder, screenNames, sleep } from "./recorder.js";

/**
 * TEMPORARY, UNCOUNTED discovery for Element X (Phase 2). Not a smoke attempt; it asserts nothing. It signs in and
 * records every screen until the app settles, to find the real Chats marker.
 */
const rec = new Recorder("elementx");

/** Published test tag, not yet seen in a v26.11.1 dump. Only recorded here, never relied on. */
const CANDIDATE = 'resource-id="home_screen-settings"';

async function observeAfterLogin(): Promise<string> {
  const started = Date.now();
  let lastKey = "";
  let changedAt = Date.now();
  let candidateAt: number | undefined;
  let screens = 0;
  while (Date.now() - started < 240_000) {
    try {
      const source = await browser.getPageSource();
      const key = screenNames(source).join("|");
      if (key !== lastKey) {
        lastKey = key;
        changedAt = Date.now();
        screens += 1;
        await rec.snapshot(browser, `post-login-${String(screens)}`, source);
      }
      if (candidateAt === undefined && source.includes(CANDIDATE)) {
        candidateAt = Date.now();
        rec.log(
          `candidate home_screen-settings seen ${String(Math.round((candidateAt - started) / 1000))} s after login`,
        );
      }
      let handled = false;
      for (const handler of EX_HANDLERS) {
        if (await handler.present(browser)) {
          rec.log(`interrupt ${handler.id}`);
          await handler.handle(browser);
          handled = true;
          break;
        }
      }
      // Discovery only: decline any other prompt that offers exactly "Not now", and record that it did.
      if (!handled && (await browser.$(EX.notNow).isExisting())) {
        rec.log("exploratory decline: another screen with Not now");
        await browser.$(EX.notNow).click();
        handled = true;
      }
      if (candidateAt !== undefined && Date.now() - candidateAt > 30_000) return "candidate stable for 30 s";
      if (!handled && Date.now() - changedAt > 90_000) return "screen unchanged for 90 s";
    } catch (error) {
      if (!isNotReadyError(error)) throw error;
      rec.log(`root-node stall ${String(Math.round((Date.now() - started) / 1000))} s after the login tap`);
      await rec.stall(browser, "after-login");
    }
    await sleep(3000);
  }
  return "240 s budget used";
}

describe("discovery Element X (uncounted, asserts nothing)", () => {
  it("records the path from launch to the settled screen after sign-in", async () => {
    const seed = readSynapseSeed(process.cwd());
    const app = readAppIdentity(process.cwd(), "elementx");
    await rec.step(browser, "install-ca", async () => {
      await disableImeContactsPrompt(rec.log);
      await installUserCa(seed.caCertPath, rec.log);
      return undefined;
    });
    await rec.step(browser, "launch", async () => {
      await launchFresh(browser, app, rec.log);
      return undefined;
    });
    await rec.step(browser, "sign-in", async () => {
      const methods = await signIn(browser, seed, rec.log, (name) => rec.snapshot(browser, name));
      return JSON.stringify(methods);
    });
    await rec.step(browser, "after-login", observeAfterLogin);
    await rec.snapshot(browser, "final");
    rec.finish();
  });
});
