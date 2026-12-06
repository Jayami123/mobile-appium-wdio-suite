import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { BW } from "../../src/mobile/bitwarden/screens.js";
import { sentinel } from "../../src/mobile/bitwarden/sentinel.js";
import {
  forceStop,
  isAlive,
  endBackgroundProcess,
  pressHome,
  relaunch,
  waitBackground,
} from "../../src/mobile/bitwarden/process.js";
import { findRoute } from "../../src/mobile/bitwarden/server-window.js";
import { logSince, makeEnv, pollUntil, sweepSeeded } from "./support.js";

/**
 * Lane 1, lock group (job p3-bw-l1-lock). One env for the file, so the run log and the dump numbering are one sequence.
 * Documented behaviour, Bitwarden Android v2026.11.1-bwpm: every vault timeout except Never runs the timeout action on the first
 * app creation (VaultLockManagerImpl.kt lines 613 to 633); the default after login is 15 minutes with action Lock
 * (SettingsRepositoryImpl.kt lines 465 to 466); Immediately is 0 minutes (VaultTimeout.kt lines 26 to 29, VaultLockManagerImpl.kt
 * lines 640 to 655); MAXIMUM_INVALID_UNLOCK_ATTEMPTS = 5, stored on disk, logout at 5 (VaultLockManagerImpl.kt lines 87 and
 * 336 to 352, cleared on success at line 267). Lock is the vault overflow menu item (VaultScreen.kt lines 245 to 253).
 */
const env = makeEnv();
const { run, seed, flows, app } = env;

async function assertLockedWithout(name: string): Promise<void> {
  await flows.waitUnlockScreen(45_000);
  assert.equal(await browser.$(BW.vaultTitle).isDisplayed(), false, "the vault list is shown while locked");
  assert.equal((await flows.pageSource()).includes(name), false, "the item name is in the page source while locked");
}

async function unlockAndSee(name: string): Promise<void> {
  await flows.typeUnlock(seed.masterPassword);
  await flows.waitVaultList(60_000);
  await flows.waitItemListed(name);
}

void describe("P3-BW-LOCK-001 the lock survives process death", () => {
  const name = sentinel(env.runId, "lock001", "name");
  after(async () => {
    await sweepSeeded(env, "P3-BW-LOCK-001");
  });

  void it("shows the unlock screen after a background kill and after a force-stop, never the vault", async () => {
    await flows.signIn(seed.email, env.launch);
    await flows.waitVaultList();
    await flows.createLogin(name, sentinel(env.runId, "lock001", "user"), sentinel(env.runId, "lock001", "pw"));
    await flows.waitItemListed(name);

    // am kill only ends a cached (background) process, so the app goes to the background first.
    await pressHome();
    await waitBackground(browser, app);
    assert.notEqual(
      await endBackgroundProcess(app, run.log),
      undefined,
      "ENVIRONMENT: the background process could not be ended",
    );
    await relaunch(browser, app, run.log);
    await assertLockedWithout(name);
    await unlockAndSee(name);

    await forceStop(app);
    assert.equal(await isAlive(app), false, "ENVIRONMENT: am force-stop did not end the process");
    await relaunch(browser, app, run.log);
    await assertLockedWithout(name);
    await unlockAndSee(name);
  });
});

void describe("P3-BW-LOCK-002 the session timeout locks on background", () => {
  const name = sentinel(env.runId, "lock002", "name");
  after(async () => {
    await sweepSeeded(env, "P3-BW-LOCK-002");
  });

  void it("stays unlocked with the default 15 minutes (control), locks with Immediately", async () => {
    await flows.signIn(seed.email, env.launch);
    await flows.waitVaultList();
    await flows.createLogin(name, sentinel(env.runId, "lock002", "user"), sentinel(env.runId, "lock002", "pw"));

    // Control: the default 15 minutes, Home and straight back (well inside 30 s), still unlocked.
    await pressHome();
    await waitBackground(browser, app);
    await relaunch(browser, app, run.log);
    await flows.waitVaultList(30_000);
    await flows.waitItemListed(name);
    assert.equal(await flows.unlockScreenShown(), false, "the control locked within 30 s on the default timeout");

    await flows.setSessionTimeout("immediately");
    await flows.waitItemListed(name);
    await pressHome();
    await waitBackground(browser, app);
    // androidx ProcessLifecycleOwner reports the background 700 ms after the last activity stops (TIMEOUT_MS), and the lock
    // job starts then (VaultLockManagerImpl.kt lines 640 to 655, delay 0 for Immediately): a documented time passage.
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    await relaunch(browser, app, run.log);
    await assertLockedWithout(name);
  });
});

void describe("P3-BW-LOCK-003 the wrong-unlock counter survives process death", () => {
  const wrong = sentinel(env.runId, "lock003", "wrong");

  async function lockedVault(): Promise<void> {
    await flows.signIn(seed.email, env.launch);
    await flows.waitVaultList();
    await flows.lockFromOverflow();
    await flows.waitUnlockScreen();
  }

  async function wrongAttempt(): Promise<void> {
    await flows.typeUnlock(wrong);
    await new Promise((resolve) => setTimeout(resolve, 2_000)); // the error dialog draws; its text is recorded below
    run.log(`wrong unlock screen texts: ${await flows.screenTexts()}`);
    await flows.dismissErrorAlert();
  }

  void it("logs out on the 5th wrong attempt although the process died in between", async () => {
    await lockedVault();
    const since = new Date().toISOString();
    for (let i = 0; i < 4; i++) {
      await wrongAttempt();
      assert.equal(await flows.unlockScreenShown(), true, `attempt ${String(i + 1)}: the unlock screen is gone early`);
    }
    await pressHome();
    await waitBackground(browser, app);
    assert.notEqual(
      await endBackgroundProcess(app, run.log),
      undefined,
      "ENVIRONMENT: the background process could not be ended",
    );
    await relaunch(browser, app, run.log);
    await flows.waitUnlockScreen(45_000);
    await wrongAttempt();
    await flows.waitLoginScreen();
    assert.equal(await flows.unlockScreenShown(), false, "still on the unlock screen after the 5th wrong attempt");
    // The check is local: the wrong attempts send no token request.
    const window = await logSince(since);
    assert.equal(
      findRoute(window, { method: "POST", path: /^\/identity\/connect\/token$/ }).length,
      0,
      "a wrong unlock attempt reached the token endpoint",
    );
  });

  void it("control: a correct unlock after 4 wrong ones resets the count", async () => {
    await lockedVault();
    for (let i = 0; i < 4; i++) await wrongAttempt();
    await flows.typeUnlock(seed.masterPassword);
    await flows.waitVaultList(60_000);
    await flows.lockFromOverflow();
    await flows.waitUnlockScreen();
    await wrongAttempt();
    assert.equal(await flows.unlockScreenShown(), true, "one wrong attempt after the reset logged the user out");
  });
});

void describe("P3-BW-RACE-002 double Save and Save then kill", () => {
  const name = sentinel(env.runId, "race002", "name");
  after(async () => {
    await sweepSeeded(env, "P3-BW-RACE-002");
  });

  const countOwned = async (): Promise<number> => {
    const session = await env.session(seed.email, seed.masterPassword);
    return (await env.client.listCiphers(session)).filter((c) => c.name === name).length;
  };

  void it("a double tap on Save creates exactly one cipher", async () => {
    await flows.signIn(seed.email, env.launch);
    await flows.waitVaultList();
    await flows.fillNewLogin(name, sentinel(env.runId, "race002", "user"), sentinel(env.runId, "race002", "pw"));
    const save = browser.$(BW.itemSave);
    await save.click();
    try {
      await save.click();
      run.log("second Save tap landed");
    } catch {
      run.log("second Save tap found no Save control (the screen had already closed)");
    }
    await flows.closeSavedItem();
    await pollUntil("the saved cipher", async () => ((await countOwned()) > 0 ? true : undefined), 20_000);
    await new Promise((resolve) => setTimeout(resolve, 10_000)); // a late second create would show within 10 s
    assert.equal(await countOwned(), 1, "REST must show exactly one cipher with the sentinel");
  });

  void it("Save then an immediate force-stop leaves zero or one cipher, never two, and the app comes back locked", async () => {
    const killed = sentinel(env.runId, "race002", "killname");
    await flows.signIn(seed.email, env.launch);
    await flows.waitVaultList();
    await flows.fillNewLogin(killed, sentinel(env.runId, "race002", "user2"), sentinel(env.runId, "race002", "pw2"));
    await browser.$(BW.itemSave).click();
    await forceStop(app);
    await relaunch(browser, app, run.log);
    await flows.waitUnlockScreen(45_000);
    await new Promise((resolve) => setTimeout(resolve, 5_000)); // the server settles a request that was already sent
    const session = await env.session(seed.email, seed.masterPassword);
    const count = (await env.client.listCiphers(session)).filter((c) => c.name === killed).length;
    run.log(`after Save and force-stop: ${String(count)} cipher(s) with the sentinel`);
    assert.ok(count <= 1, "a force-stop after Save must leave zero or one cipher, never two");
    assert.equal(await countOwned(), 1, "the first test's cipher changed");
  });
});
