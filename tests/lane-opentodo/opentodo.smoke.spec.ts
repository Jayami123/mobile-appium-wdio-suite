import { strict as assert } from "node:assert";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { remote, type Browser } from "webdriverio";
import { Evidence } from "../../src/fixtures/evidence.js";
import { readOpenTodoSeed } from "../../src/fixtures/product-seed.js";
import { dumpLogcat } from "../../src/oracles/adb.js";
import { findSecretNames } from "../../src/oracles/secret-scan.js";
import { connectAndSignIn, openSettings, OPENTODO } from "../../src/page-objects/opentodo/setup.page.js";
import { APPIUM, sessionCapabilities } from "../../wdio.conf.js";

/**
 * P3-OT-SMOKE-001: OpenTodo connects to the harness server over plain http (second CONNECT ANYWAY tap), signs in as the
 * seeded owner, reaches the task list and opens settings. Emulator job only (scripts/ci/run-ot-smoke.sh). No retries.
 */
const root = process.cwd();
const dir = join(root, "artifacts", "opentodo");
const ev = new Evidence(join(dir, "smoke"));
const seed = readOpenTodoSeed(root);
let driver: Browser | undefined;

void describe("P3-OT-SMOKE-001 OpenTodo sign-in reaches settings", { concurrency: false }, () => {
  before(async () => {
    driver = await remote({
      hostname: APPIUM.hostname,
      port: APPIUM.port,
      path: APPIUM.path,
      logLevel: "warn",
      capabilities: { ...sessionCapabilities(OPENTODO), "appium:autoLaunch": false, "appium:noReset": true },
    });
  });

  after(async () => {
    if (driver !== undefined) await driver.deleteSession();
  });

  void it("connects, signs in as the seeded owner and opens settings", async () => {
    assert.ok(driver, "no driver session");
    await connectAndSignIn(driver, ev, seed);
    const screen = await openSettings(driver, ev);
    writeFileSync(join(dir, "settings-screen.json"), JSON.stringify(screen, null, 2), "utf8");
  });

  void it("logcat does not contain the seeded credentials", async () => {
    const log = await dumpLogcat();
    const hits = findSecretNames(new Uint8Array(log), [{ name: "OWNER_PASSWORD", value: seed.ownerPassword }]);
    assert.deepEqual(hits, [], `credential variables found in logcat: ${hits.join(", ")}`);
  });
});
