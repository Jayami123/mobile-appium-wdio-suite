import { strict as assert } from "node:assert";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { remote, type Browser } from "webdriverio";
import { Evidence } from "../../src/fixtures/evidence.js";
import { readSynapseSeed } from "../../src/fixtures/product-seed.js";
import { dumpLogcat } from "../../src/oracles/adb.js";
import { disableImeContactsPrompt, installUserCa } from "../../src/oracles/emulator.js";
import { findSecretNames } from "../../src/oracles/secret-scan.js";
import { ELEMENT_X, signInToChats } from "../../src/page-objects/elementx/signin.page.js";
import { APPIUM, sessionCapabilities } from "../../wdio.conf.js";

/**
 * P3-EX-SMOKE-001: Element X signs in to the harness Synapse over https (harness CA in the user store) and reaches Chats.
 * Runs on the emulator job only (scripts/ci/run-elementx-smoke.sh). No retries; a failed step keeps its dump and screenshot.
 */
const root = process.cwd();
const dir = join(root, "artifacts", "elementx");
const ev = new Evidence(join(dir, "smoke"));
const seed = readSynapseSeed(root);
let driver: Browser | undefined;
let screen: { ids: string[]; names: string[] } | undefined;

void describe("P3-EX-SMOKE-001 Element X sign-in reaches Chats", { concurrency: false }, () => {
  before(async () => {
    await disableImeContactsPrompt(ev);
    const hash = await installUserCa(seed.caCertPath, ev);
    ev.log(`user CA installed (${hash})`);
    driver = await remote({
      hostname: APPIUM.hostname,
      port: APPIUM.port,
      path: APPIUM.path,
      logLevel: "warn",
      capabilities: { ...sessionCapabilities(ELEMENT_X), "appium:autoLaunch": false, "appium:noReset": true },
    });
  });

  after(async () => {
    if (driver !== undefined) await driver.deleteSession();
  });

  void it("signs in as the seeded user and lands on Chats", async () => {
    assert.ok(driver, "no driver session");
    try {
      screen = await signInToChats(driver, ev, seed);
    } finally {
      if (screen !== undefined) writeFileSync(join(dir, "chats-screen.json"), JSON.stringify(screen, null, 2), "utf8");
    }
  });

  void it("logcat does not contain the seeded credentials", async () => {
    const log = await dumpLogcat();
    const hits = findSecretNames(new Uint8Array(log), [{ name: "ALICE_PASSWORD", value: seed.alicePassword }]);
    assert.deepEqual(hits, [], `credential variables found in logcat: ${hits.join(", ")}`);
  });
});
