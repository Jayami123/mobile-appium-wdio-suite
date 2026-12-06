import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { BW } from "../../src/mobile/bitwarden/screens.js";
import { findRoute } from "../../src/mobile/bitwarden/server-window.js";
import { logSince, makeEnv } from "./support.js";

/**
 * P3-BW-SESS-003 (job p3-bw-l1-rate, alone: it blocks logins from the IP for the refill time). Vaultwarden 1.37.5 limits the
 * password grant per client IP (identity.rs line 376): LOGIN_RATELIMIT_SECONDS=60 and LOGIN_RATELIMIT_MAX_BURST=10 by default
 * (.env.template lines 480 to 483). The harness sets neither. The runner and the app share the client IP 172.18.0.1
 * (discovery runs 47577930959 and 47612133565), so the runner can spend the burst.
 */
const env = makeEnv();
const { run, seed, flows, client } = env;

void describe("P3-BW-SESS-003 the login rate limit", () => {
  void it("answers 429 to the app while limited, makes no retry loop, and logs in after the refill", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 14; i++)
      statuses.push((await client.tryLogin(seed.email, `p3bw-${env.runId}-wrong-${String(i)}`)).status);
    run.log(`runner grants with a wrong password: ${statuses.join(",")}`);
    assert.ok(
      statuses.includes(429),
      "ENVIRONMENT: the burst was not exhausted by the runner; the limit never answered 429",
    );

    // The app's attempt: the sign-in flow taps Log in once.
    const since = new Date().toISOString();
    await flows.signIn(seed.email, env.launch);
    await new Promise((resolve) => setTimeout(resolve, 6_000)); // the app's request and its answer; the log is the oracle
    // Observed in run 47613435246: the app answers a 429 with an alert "An error has occurred: This is not a recognized
    // Bitwarden server. You may need to check with your provider or update your server." (recorded, then pinned).
    const alert = await flows.alertText();
    run.log(`limited screen alert: ${alert ?? "none"}`);
    assert.ok(alert?.startsWith("An error has occurred") === true, "the app shows no error alert while limited");
    assert.match(alert, /not a recognized Bitwarden server/, "the 429 alert text changed");
    assert.equal(await browser.$(BW.vaultTitle).isDisplayed(), false, "the vault shows while the IP is limited");
    assert.equal(await flows.dismissErrorAlert(), true, "the alert could not be dismissed");
    assert.equal(await browser.$(BW.masterPassword).isDisplayed(), true, "the app left the login screen");
    const limited = findRoute(await logSince(since), {
      method: "POST",
      path: /^\/identity\/connect\/token$/,
    });
    assert.equal(limited.length, 1, "the app must send exactly one token request for one tap (no retry loop)");
    assert.equal(limited[0]?.status, 429, "the app's attempt must be answered 429");

    // One token is replenished every LOGIN_RATELIMIT_SECONDS (60); 70 s leaves a margin. A time passage, never a screen wait.
    await new Promise((resolve) => setTimeout(resolve, 70_000));
    await flows.tap("log in again", BW.loginWithMasterPassword);
    await flows.waitVaultList(60_000);
  });
});
