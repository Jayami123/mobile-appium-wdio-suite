import { strict as assert } from "node:assert";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { readVaultwardenSeed } from "../../src/fixtures/product-seed.js";
import { BW, BW_HANDLERS, signInSteps } from "../../src/mobile/bitwarden/screens.js";
import { recordScreenCapture } from "../../src/mobile/bitwarden/screen-capture.js";
import { checkTokenGrant } from "../../src/mobile/bitwarden/server-log.js";
import { launchFresh } from "../../src/mobile/device.js";
import { readAppIdentity } from "../../src/mobile/pins.js";
import { waitReady } from "../../src/mobile/ready.js";
import { SmokeRun } from "../../src/mobile/smoke-run.js";

/**
 * Bitwarden spike (no plan-v2 case id; gates G0 to G6 in docs/evidence/p3-bw-spike.md): Bitwarden Android logs in to the
 * harness Vaultwarden over https as the seeded account, with the harness CA in the user store (installed before the session,
 * in wdio.conf.ts), reaches the empty vault, and the Vaultwarden log shows the token grant inside the test window.
 * FLAG_SECURE is accepted product behaviour: the screenshots are recorded (G3), never asserted; the page source is the evidence.
 */
describe("Bitwarden spike: seeded login reaches the vault list", () => {
  it("logs in over https, shows the empty vault, and the server granted the token", async () => {
    const run = new SmokeRun("bitwarden");
    const seed = readVaultwardenSeed(process.cwd());
    assert.equal(new URL(seed.publicHttpsUrl).protocol, "https:", "the harness address must be https");
    const common = { handlers: run.watch(BW_HANDLERS), log: run.log };
    const runDir = join(process.cwd(), "artifacts", "bitwarden", "run");
    const windowStart = new Date().toISOString();

    await run.step(browser, {
      name: "launch",
      run: async () => {
        await launchFresh(browser, readAppIdentity(process.cwd(), "bitwarden"), run.log);
        return "launched";
      },
    });
    for (const step of signInSteps(browser, seed, common)) {
      await run.step(browser, step);
      if (step.name === "welcome-log-in") await recordScreenCapture(browser, runDir, "login-screen", run.log);
    }

    // The vault list: title, add-item control and the vault tab. "Import saved logins" is an inline card and is not tapped.
    await run.step(browser, {
      name: "vault-list",
      run: async () => {
        for (const [what, selector] of [
          ["vault title", BW.vaultTitle],
          ["add item control", BW.vaultAddItem],
          ["vault tab", BW.vaultTab],
        ] as const) {
          const shown = await waitReady(browser, async () => browser.$(selector).isDisplayed(), {
            what: `${what} displayed`,
            timeoutMs: 90_000,
          });
          assert.equal(shown, true, `${what} is not displayed`);
        }
        return "My vault, add item and vault tab displayed";
      },
    });
    await recordScreenCapture(browser, runDir, "vault-list", run.log);

    // The server side of the verdict. The window of the log goes to the artifacts and is redacted before upload.
    const server = await checkTokenGrant(windowStart);
    writeFileSync(join(runDir, "vaultwarden-window.log"), server.window, "utf8");
    run.log(
      `server side: ${server.ok ? `${String(server.grants.length)} token grant line(s) in the window` : (server.error ?? "failed")}`,
    );
    assert.equal(server.ok, true, server.error ?? "SERVER-SIDE: the token grant check failed");
    run.log(`overlays closed, in order: ${run.fired.join(", ") || "none"}`);
  });
});
