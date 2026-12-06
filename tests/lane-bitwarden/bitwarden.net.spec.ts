import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { hostReachable, setAirplane } from "../../src/mobile/bitwarden/device-net.js";
import { textContains } from "../../src/mobile/bitwarden/flows.js";
import { forceStop, relaunch } from "../../src/mobile/bitwarden/process.js";
import { BW } from "../../src/mobile/bitwarden/screens.js";
import { routeLines } from "../../src/mobile/bitwarden/server-window.js";
import { logSince, makeEnv, pollUntil, sweepSeeded } from "./support.js";

/**
 * P3-BW-NET-001 (job p3-bw-l2-net). Evidence: discovery run 47639882473 (artifact p3-bw-l2-disc-b): `cmd connectivity
 * airplane-mode` works on this image, the host ping to 10.0.2.2 proves offline, the app unlocks offline (local key derivation,
 * harness ADR 0011 D7) and lists the item. The offline edit behaviour was not captured in discovery: it is recorded the first
 * time and pinned after. Whatever the app does, the server must end with exactly one cipher whose decrypted name is the
 * original or the edit, never two and never a half edit.
 */
const env = makeEnv();
const { run, seed, flows, app, client } = env;
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

void describe("P3-BW-NET-001 offline cache, then reconnect", () => {
  after(async () => {
    // Restore: airplane mode off, proven by a successful ping, never assumed.
    await setAirplane(false);
    await pollUntil("the host reachable again", async () => ((await hostReachable()) ? true : undefined), 40_000);
    await sweepSeeded(env, "P3-BW-NET-001");
  });

  void it("unlocks offline, records the offline edit, and the server holds exactly one cipher after reconnect", async () => {
    const original = `p3bw-${env.runId}-net001-name`;
    const edited = `p3bw-${env.runId}-net001-edit`;
    await flows.signIn(seed.email, env.launch);
    await flows.waitVaultList();
    await flows.createLogin(original, `p3bw-${env.runId}-net001-user`, `p3bw-${env.runId}-net001-pw`);
    await flows.waitItemListed(original);

    await setAirplane(true);
    await pause(3_000); // the radios go down before the reachability check
    assert.equal(await hostReachable(), false, "ENVIRONMENT: the host is still reachable with airplane mode on");
    const offlineSince = new Date().toISOString();

    await forceStop(app);
    await relaunch(browser, app, run.log);
    await flows.waitUnlockScreen(60_000);
    await flows.typeUnlock(seed.masterPassword);
    await flows.waitVaultList(60_000);
    await flows.waitItemListed(original);
    assert.equal(routeLines(await logSince(offlineSince)).length, 0, "the app reached the server while offline");

    // The offline edit: recorded the first time, then pinned. The name field is cleared first (discovery bug: it appended).
    await flows.tap("open item", textContains(original));
    await flows.tap("edit", BW.itemEdit);
    await browser.$(BW.itemName).clearValue();
    await flows.type("item name", BW.itemName, edited, false);
    await flows.tap("save", BW.itemSave);
    await pause(5_000); // the app answers before the screen is read
    // Observed in run 47641127745: Save offline is refused with "Internet connection required: Please connect to the internet
    // before continuing." Pinned below; nothing is queued.
    const alert = (await flows.alertText()) ?? "none";
    run.log(`offline edit: alert=${alert}`);
    assert.match(alert, /Internet connection required/, "the offline edit alert changed or did not show");

    await setAirplane(false);
    await pollUntil("the host reachable again", async () => ((await hostReachable()) ? true : undefined), 40_000);
    await pause(3_000); // the radios settle before the app is asked to sync
    await flows.dismissErrorAlert();
    await flows.leaveToTabs();
    await flows.syncNowFromSettings();
    await pause(8_000); // the sync and any queued write reach the server

    const session = await env.session(seed.email, seed.masterPassword);
    const list = await client.listCiphers(session);
    const names = list.map((c) => c.name);
    run.log(`server after reconnect: ${String(list.length)} cipher(s), names: ${names.join(", ")}`);
    assert.equal(list.length, 1, "the server must hold exactly one cipher after the reconnect");
    assert.equal(names[0], original, "the refused offline edit must leave the original name on the server");
    run.log(`offline edit outcome: the server kept the original; the edit name ${edited} is absent`);
  });
});
