import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { emulatorUrl, readOpenTodoSeed } from "../../src/fixtures/product-seed.js";
import { launchFresh } from "../../src/mobile/device.js";
import { connectSteps, OT, OT_HANDLERS, settingsSteps, signInSteps } from "../../src/mobile/opentodo/screens.js";
import { readAppIdentity } from "../../src/mobile/pins.js";
import { waitReady } from "../../src/mobile/ready.js";
import { SmokeRun } from "../../src/mobile/smoke-run.js";
import { webViewHosts } from "../../src/mobile/webview.js";

/**
 * P3-OT-SMOKE-001: OpenTodo connects to the harness server over plain http through the app's own warning and a second
 * tap, loads that server in its WebView, signs in as the seeded owner and opens Settings.
 */
describe("P3-OT-SMOKE-001 OpenTodo sign-in reaches Settings", () => {
  it("connects through the warning, signs in as the seeded owner and opens Settings", async () => {
    const run = new SmokeRun("opentodo");
    const seed = readOpenTodoSeed(process.cwd());
    const app = readAppIdentity(process.cwd(), "opentodo");
    const common = { handlers: run.watch(OT_HANDLERS), log: run.log };

    await run.step(browser, {
      name: "launch",
      run: async () => {
        await launchFresh(browser, app, run.log);
        return "launched";
      },
    });
    for (const step of connectSteps(browser, seed, common)) await run.step(browser, step);

    run.log("step: webview-host");
    const hosts = await webViewHosts(browser, app.appPackage);
    run.log(`webview hosts: ${hosts.join(", ")}`);
    assert.deepEqual(hosts, [new URL(emulatorUrl(seed.baseUrl)).host], "the WebView must show the harness server only");
    run.log("connect path: warning, then second tap");

    for (const step of signInSteps(browser, seed, common)) await run.step(browser, step);
    for (const step of settingsSteps(browser, seed, common)) await run.step(browser, step);

    const shown = await waitReady(browser, async () => browser.$(OT.settings).isDisplayed(), {
      what: "Settings marker displayed",
      timeoutMs: 30_000,
    });
    assert.equal(shown, true, "the Settings screen marker is not displayed");
    run.log(`overlays closed, in order: ${run.fired.join(", ") || "none"}`);
  });
});
