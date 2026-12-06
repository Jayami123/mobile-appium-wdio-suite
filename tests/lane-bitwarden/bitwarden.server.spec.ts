import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { ADB_DEVICE, scanAll } from "../../src/mobile/bitwarden/data-scan.js";
import { BW } from "../../src/mobile/bitwarden/screens.js";
import { sentinel } from "../../src/mobile/bitwarden/sentinel.js";
import { findRoute } from "../../src/mobile/bitwarden/server-window.js";
import { base32Decode, totp, waitForFreshStepMs } from "../../src/mobile/bitwarden/totp.js";
import { textContains } from "../../src/mobile/bitwarden/flows.js";
import type { VwSession } from "../../src/mobile/bitwarden/vw-api.js";
import { logSince, makeEnv, pollUntil, sweepSeeded } from "./support.js";

/**
 * Lane 1, server group (job p3-bw-l1-server). Order matters (D14): SESS-001 is last, because the security-stamp reset removes
 * every device of the seeded user. Runtime users B and C are registered with the seeded master password (D6) and deleted in
 * `after`. Statuses below are the ones measured in discovery runs 47577930959 and 47612133565 on Vaultwarden 1.37.5.
 */
const env = makeEnv();
const { run, seed, flows, client } = env;
const domain = "p3.test";
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** A document wait is never a screen wait: the next TOTP step, the one passage allowed by D7 (RFC 6238 section 4.2). */
async function freshCode(key: string): Promise<string> {
  const wait = waitForFreshStepMs(Date.now());
  if (wait > 0) await pause(wait);
  return totp(base32Decode(key), Date.now());
}

void describe("P3-BW-IDOR-001 another user's cipher never reaches the seeded user", () => {
  const emailB = `p3bw-${env.runId}-idor001-b@${domain}`;
  let userB: VwSession | undefined;
  let idB: string | undefined;
  after(async () => {
    const errors: string[] = [];
    try {
      if (userB !== undefined && idB !== undefined) await client.deleteCipher(userB, idB);
      if (userB !== undefined) await client.deleteAccount(userB, seed.masterPassword);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "cleanup failed");
    }
    if (errors.length > 0) throw new Error(errors.join(" ; "));
  });

  void it("refuses GET, PUT and DELETE, shows nothing of B in the app or its data, and leaves B unchanged", async () => {
    const bName = sentinel(env.runId, "idor001", "bname");
    await client.register(emailB, seed.masterPassword);
    userB = await env.session(emailB, seed.masterPassword);
    idB = await client.createLogin(
      userB,
      bName,
      sentinel(env.runId, "idor001", "buser"),
      sentinel(env.runId, "idor001", "bpw"),
    );
    const before = await client.cipherState(userB, idB);
    assert.ok(before !== undefined && before.name === bName, "B's cipher was not created as expected");
    const bRaw = JSON.parse((await client.rawCipher(userB, "GET", idB)).text) as Record<string, unknown>;
    const rawName = bRaw["name"] ?? bRaw["Name"];
    const bEncName = typeof rawName === "string" ? rawName : "";
    assert.ok(bEncName.length > 8, "could not read B's encrypted name for the leak check");

    // The seeded user A is on the device and syncs.
    await flows.signIn(seed.email, env.launch);
    await flows.waitVaultList();
    await flows.syncNowFromSettings();
    await browser.$(BW.vaultTab).click();
    await flows.waitVaultList(30_000);
    const source = await flows.pageSource();
    assert.equal(source.includes(bName), false, "B's sentinel is in A's page source");
    assert.equal(source.includes(idB), false, "B's cipher id is in A's page source");

    // As A, through REST: every call is refused, and nothing of B comes back.
    const a = await env.session(seed.email, seed.masterPassword);
    const get = await client.rawCipher(a, "GET", idB);
    const putEmpty = await client.rawCipher(a, "PUT", idB, {});
    const putFull = await client.updateLogin(a, idB, sentinel(env.runId, "idor001", "hijack"), "u", "p");
    const del = await client.rawCipher(a, "DELETE", idB);
    run.log(
      `IDOR statuses as A: GET ${String(get.status)}, PUT {} ${String(putEmpty.status)}, PUT full ${String(putFull)}, DELETE ${String(del.status)}`,
    );
    assert.equal(get.status, 400, "GET status (measured 400)");
    assert.equal(putEmpty.status, 422, "PUT {} status (measured 422)");
    assert.notEqual(putFull, 200, "a full PUT of B's cipher by A must be refused");
    assert.equal(del.status, 400, "DELETE status (measured 400)");
    for (const res of [get, putEmpty, del]) {
      assert.equal(res.text.includes(bEncName), false, "a refused call returned B's data");
      assert.equal(res.text.includes(bName), false, "a refused call returned B's name");
    }

    // Nothing of B on the device, as root: file names and counts only.
    const hits = await scanAll(ADB_DEVICE, ["/data/data/com.x8bit.bitwarden", "/data/user_de/0/com.x8bit.bitwarden"], {
      bName,
      bId: idB,
    });
    for (const [label, files] of Object.entries(hits)) {
      assert.deepEqual(
        files,
        [],
        `FINDING: ${label} found in the app's data: ${files.map((f) => `${f.file} x${String(f.count)}`).join(", ")}`,
      );
    }

    // B is unchanged on the server.
    const after = await client.cipherState(userB, idB);
    assert.deepEqual(after, before, "B's cipher changed");
    assert.equal(
      (await client.listCiphers(a)).some((c) => c.id === idB),
      false,
      "A's list holds B's cipher",
    );
  });
});

void describe("P3-BW-RACE-001 a stale edit is refused and the server keeps the API's version", () => {
  after(async () => {
    await sweepSeeded(env, "P3-BW-RACE-001");
  });

  void it("keeps the runner's name, refuses the app's stale update, and never holds two ciphers", async () => {
    const original = sentinel(env.runId, "race001", "orig");
    const apiName = sentinel(env.runId, "race001", "api");
    const appName = sentinel(env.runId, "race001", "app");
    const a = await env.session(seed.email, seed.masterPassword);
    const id = await client.createLogin(a, original, "u", "p");

    await flows.signIn(seed.email, env.launch);
    await flows.waitVaultList();
    await flows.waitItemListed(original);
    await flows.tap("open item", textContains(original));
    await flows.tap("edit", BW.itemEdit);
    run.log(`edit screen texts: ${await flows.screenTexts()}`);
    await browser.$(BW.itemName).clearValue();
    await flows.type("item name", BW.itemName, appName, false);

    // The runner changes the same cipher while the app holds the old copy.
    const since = new Date().toISOString();
    assert.equal(await client.updateLogin(a, id, apiName, "u", "p"), 200, "the runner's own update failed");
    await flows.tap("item save", BW.itemSave);
    await pause(8_000); // the app's request and its answer; the log below is the oracle
    run.log(`after the stale Save, screen texts: ${await flows.screenTexts()}`);
    const window = await logSince(since);
    const refused = findRoute(window, { method: "PUT", path: /^\/api\/ciphers\/<cipher_id>$/, status: 400 });
    assert.ok(
      refused.length >= 1,
      "SERVER-SIDE: no refused PUT (400) from the app; the app may have re-synced first (record)",
    );

    const fresh = await env.session(seed.email, seed.masterPassword);
    const list = await client.listCiphers(fresh);
    assert.equal(list.length, 1, "the vault must hold exactly one cipher");
    assert.equal(list[0]?.name, apiName, "the server must keep the API's name");
  });
});

void describe("P3-BW-SESS-002 TOTP two-step login", () => {
  const emailC = `p3bw-${env.runId}-sess002-c@${domain}`;
  let userC: VwSession | undefined;
  after(async () => {
    if (userC !== undefined) await client.deleteAccount(userC, seed.masterPassword);
  });

  void it("refuses a wrong code, accepts the right one, and refuses its replay", async () => {
    await client.register(emailC, seed.masterPassword);
    userC = await env.session(emailC, seed.masterPassword);
    const { key, verificationToken } = await client.authenticatorKey(userC, seed.masterPassword);
    assert.equal(
      await client.enableAuthenticator(userC, key, await freshCode(key), verificationToken),
      200,
      "2FA could not be enabled",
    );

    const since = new Date().toISOString();
    await flows.signIn(emailC, env.launch);
    await pollUntil(
      "the two-step screen",
      async () => ((await browser.$(BW.twoStepCode).isDisplayed()) ? true : undefined),
      60_000,
    );
    run.log(`two-step code field locator: ${BW.twoStepCode}`);

    await flows.type("two-step wrong code", BW.twoStepCode, "000000", false);
    // Observed in run 47614461719: the alert reads "An error has occurred: Invalid TOTP code! Server time: ... UTC IP: ...".
    await flows.tap("continue", BW.twoStepContinue);
    await pause(3_000); // the error draws; its text is recorded
    run.log(`wrong code alert: ${(await flows.alertText()) ?? "none"}`);
    assert.match((await flows.alertText()) ?? "", /Invalid TOTP code/, "the wrong-code alert text changed");
    assert.equal(await flows.dismissErrorAlert(), true, "no error alert after a wrong code");
    const afterWrong = await logSince(since);
    assert.equal(
      findRoute(afterWrong, { method: "POST", path: /^\/identity\/connect\/token$/, status: 200 }).length,
      0,
      "a wrong code was granted",
    );
    assert.equal(await browser.$(BW.vaultTitle).isDisplayed(), false, "the vault shows after a wrong code");

    await browser.$(BW.twoStepCode).clearValue();
    const code = await freshCode(key);
    await flows.type("two-step code", BW.twoStepCode, code, false);
    await flows.tap("continue", BW.twoStepContinue);
    await flows.waitVaultList(60_000);
    const afterRight = await logSince(since);
    const tokens = findRoute(afterRight, { method: "POST", path: /^\/identity\/connect\/token$/ });
    const firstOk = tokens.findIndex((t) => t.status === 200);
    assert.ok(
      firstOk >= 1 && tokens.slice(0, firstOk).every((t) => t.status === 400),
      "the grants must be 400 first, then 200",
    );

    // Replay of the used code through the API.
    const replaySince = new Date().toISOString();
    const replay = await client.tryLogin(emailC, seed.masterPassword, {
      twoFactorToken: code,
      twoFactorProvider: "0",
      twoFactorRemember: "0",
    });
    assert.notEqual(replay.status, 200, "the replayed code was accepted");
    const replayLog = await logSince(replaySince);
    assert.match(replayLog, /has already been used/, "the log must show the refused reuse");
  });
});

void describe("P3-BW-SESS-001 a server-side deauthorization signs the app out", () => {
  after(async () => {
    await sweepSeeded(env, "P3-BW-SESS-001");
  });

  void it("signs the app out after a security-stamp reset and refuses the old token", async () => {
    const name = sentinel(env.runId, "sess001", "name");
    const old = await env.session(seed.email, seed.masterPassword);
    await client.createLogin(old, name, "u", "p");
    await flows.signIn(seed.email, env.launch);
    await flows.waitVaultList();
    await flows.waitItemListed(name);

    const since = new Date().toISOString();
    assert.equal(await client.securityStamp(old, seed.masterPassword), 200, "the security-stamp reset failed");
    env.forgetSession(seed.email);
    await assert.rejects(client.listCiphers(old), /status 401/, "the pre-revoke token must be refused (401)");

    await flows.syncNowFromSettings();
    await flows.waitLoginScreen(60_000);
    run.log(`signed-out screen texts: ${await flows.screenTexts()}`);
    assert.equal((await flows.pageSource()).includes(name), false, "the item name is still in the page source");
    const window = await logSince(since);
    assert.ok(
      findRoute(window, { method: "GET", path: /^\/api\/sync/, status: 401 }).length >= 1,
      "SERVER-SIDE: no 401 on the app's sync",
    );
  });
});
