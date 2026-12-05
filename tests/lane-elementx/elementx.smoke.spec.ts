// Not run in CI: Element X is blocked by PRODUCT BUG P3-EX-BUG-001 (docs/findings/P3-EX-BUG-001-element-x-main-thread-hang-after-login.md).
import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { readSynapseSeed } from "../../src/fixtures/product-seed.js";
import { launchFresh } from "../../src/mobile/device.js";
import { EX, EX_HANDLERS, signInSteps } from "../../src/mobile/elementx/screens.js";
import { readAppIdentity } from "../../src/mobile/pins.js";
import { waitReady } from "../../src/mobile/ready.js";
import { settle } from "../../src/mobile/settle.js";
import { SmokeRun } from "../../src/mobile/smoke-run.js";

/**
 * P3-EX-SMOKE-001: Element X signs in to the harness Synapse over https, with the harness CA in the user store
 * (installed before the session, in wdio.conf.ts), as the seeded Alice, and lands on Chats.
 */
describe("P3-EX-SMOKE-001 Element X sign-in reaches Chats", () => {
  it("signs in as the seeded user over https and lands on Chats", async () => {
    const run = new SmokeRun("elementx");
    const seed = readSynapseSeed(process.cwd());
    assert.equal(new URL(seed.publicHttpsUrl).protocol, "https:", "the harness address must be https");
    const common = { handlers: run.watch(EX_HANDLERS), log: run.log };

    await run.step(browser, {
      name: "launch",
      run: async () => {
        await launchFresh(browser, readAppIdentity(process.cwd(), "elementx"), run.log);
        return "launched";
      },
    });
    for (const step of signInSteps(browser, seed, common)) await run.step(browser, step);
    await run.step(browser, {
      name: "chats",
      run: async () => {
        await settle(browser, { ...common, what: "chats", target: EX.chats, quietMs: 8000, timeoutMs: 120_000 });
        return "Chats marker free of overlays for 8 s";
      },
    });

    const shown = await waitReady(browser, async () => browser.$(EX.chats).isDisplayed(), {
      what: "Chats marker displayed",
      timeoutMs: 30_000,
    });
    assert.equal(shown, true, "the Chats screen marker is not displayed");
    run.log(`overlays closed, in order: ${run.fired.join(", ") || "none"}`);
  });
});
