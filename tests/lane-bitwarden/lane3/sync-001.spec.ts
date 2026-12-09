import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { ADB_DEVICE, scanAll } from "../../../src/mobile/bitwarden/data-scan.js";
import { BW } from "../../../src/mobile/bitwarden/screens.js";
import { findRoute, routeLines } from "../../../src/mobile/bitwarden/server-window.js";
import { sentinel } from "../../../src/mobile/bitwarden/sentinel.js";
import { kdfChangeBody, passwordChangeBody, passwordKeys } from "../../../src/mobile/bitwarden/vw-account.js";
import { loadHarnessCrypto } from "../../../src/mobile/bitwarden/vw-crypto.js";
import { logSince, makeEnv } from "../support.js";
import { deleteDisposable, loginWithPassword, noter, pause, runDir, saveDump } from "./support.js";

/**
 * P3-BW-SYNC-001: master password and KDF changed on another device (lane 3, promoted from discovery job c).
 * Regression guard, expected protected. Oracle, as in the case list:
 *   - device A (the app, locked, with the old password) unlocks with the OLD password from its local copy (pinned, asserted);
 *   - the first sync call after that is refused with 401, the app logs out, and the server log holds no 5xx;
 *   - after the logout the item name is absent from the page source and from the adb-root scan of the app data;
 *   - the NEW password reaches the vault only after a fresh login (the login screen is shown first).
 * Two tests, each with its own disposable account registered by the spec: the first changes the password
 * (POST /api/accounts/password), the second changes only the KDF (POST /api/accounts/kdf, 650000 iterations, same password).
 * The shared seeded account is never touched. Cleanup deletes the disposable account with its current password and KDF,
 * and a failed cleanup fails the case.
 */

const caseId = "P3-BW-SYNC-001";
const env = makeEnv();
const { client, flows, seed } = env;
const KDF_NEW = 650_000;
const DATA_DIRS = ["/data/data/com.x8bit.bitwarden", "/data/user_de/0/com.x8bit.bitwarden"];

interface Disposable {
  email: string;
  current: string;
  iterations: number | undefined;
  created: boolean;
}

async function scenario(kind: "password" | "kdf", state: Disposable): Promise<void> {
  const dir = runDir(`sync-001-${kind}`);
  const note = noter(dir);
  const oldPw = seed.masterPassword;
  const newPw = kind === "password" ? sentinel(env.runId, "sync001", "newpw") : oldPw;
  const item = sentinel(env.runId, "sync001", "item");
  const scrub = [oldPw, newPw];
  state.email = `p3bw-${env.runId}-sync001-${kind}@p3.test`;
  state.current = oldPw;
  state.created = true;
  await client.register(state.email, oldPw);
  const runner = await client.login(state.email, oldPw);
  await client.createLogin(runner, item, "u", "p");

  await flows.signIn(state.email, env.launch, oldPw);
  await flows.waitVaultList();
  await flows.waitItemListed(item);
  await flows.lockFromOverflow();
  await flows.waitUnlockScreen();
  note(`${kind}: device A locked with the old password`);

  // Device B, the runner, changes the credential from another device. The change must succeed (status 200).
  const crypto = await loadHarnessCrypto();
  if (kind === "password") {
    const keys = passwordKeys(crypto, runner.userKey, state.email, newPw, crypto.DEFAULT_PBKDF2_ITERATIONS);
    const res = await client.rawAccountPost(
      runner,
      "/api/accounts/password",
      passwordChangeBody(await client.masterHash(state.email, oldPw), keys),
    );
    assert.equal(res.status, 200, "the password change was refused (harness)");
    state.current = newPw;
  } else {
    const body = kdfChangeBody(
      crypto,
      runner.userKey,
      state.email,
      oldPw,
      await client.masterHash(state.email, oldPw),
      KDF_NEW,
    );
    const res = await client.rawAccountPost(runner, "/api/accounts/kdf", body);
    assert.equal(res.status, 200, "the KDF change was refused (harness)");
    state.iterations = KDF_NEW;
  }
  note(`${kind}: device B's change answered 200`);

  // Device A: the old password, the local copy, then Sync.
  const since = new Date().toISOString();
  await flows.type("unlock password (old)", BW.masterPassword, oldPw, true);
  await flows.tap("unlock", BW.unlockButton);
  await pause(4_000);
  const unlockedLocal = await browser
    .$(BW.vaultTitle)
    .isDisplayed()
    .catch(() => false);
  assert.equal(unlockedLocal, true, "pinned behaviour: the old password unlocks the local copy");
  await flows.syncNowFromSettings();
  await pause(10_000);

  const window = await logSince(since);
  const sync = routeLines(window).filter((r) => r.path.startsWith("/api/sync"));
  assert.ok(sync.length >= 1, "no sync call reached the server");
  assert.equal(sync[0]?.status, 401, "the first sync call after the change must be refused with 401");
  assert.equal(routeLines(window).filter((r) => r.status >= 500).length, 0, "the server log holds a 5xx answer");
  note(`${kind}: first sync call ${String(sync.at(0)?.status)},${String(sync.length)} sync call(s), no 5xx`);

  assert.equal(await flows.loginScreenShown(), true, "the app did not log out to the login screen");
  const source = await flows.pageSource();
  saveDump(dir, "after-logout.xml", source, scrub);
  assert.equal(source.includes(item), false, "the item name is still in the page source after the logout");
  const hits = await scanAll(ADB_DEVICE, DATA_DIRS, { item });
  for (const [label, files] of Object.entries(hits)) {
    assert.deepEqual(files, [], `the item name is still in the app data (${label})`);
  }
  note(`${kind}: the item name is absent from the page source and from the adb-root data scan`);

  // The new password works only after a fresh login from the login screen.
  const sinceLogin = new Date().toISOString();
  const reached = await loginWithPassword(flows, state.email, newPw, async (s) =>
    browser
      .$(s)
      .isDisplayed()
      .catch(() => false),
  );
  assert.equal(reached, true, "the new password did not reach the vault after a fresh login");
  const tokens = findRoute(await logSince(sinceLogin), { method: "POST", path: /^\/identity\/connect\/token$/ });
  assert.ok(
    tokens.some((t) => t.status === 200),
    "no successful token grant for the fresh login",
  );
  note(`${kind}: the new password reached the vault only after the fresh login`);
}

void describe(`${caseId} master password and KDF changed on another device (regression guard)`, () => {
  const first: Disposable = { email: "", current: seed.masterPassword, iterations: undefined, created: false };
  const second: Disposable = { email: "", current: seed.masterPassword, iterations: undefined, created: false };

  after(async () => {
    // Always runs, and a failed cleanup throws: the case fails, it does not pass with a leftover account.
    for (const state of [first, second]) {
      if (!state.created) continue;
      await deleteDisposable(client, state.email, state.current, state.iterations);
    }
  });

  void it("password change: device B changes the master password, device A unlocks with the old one and syncs", async () => {
    await scenario("password", first);
  });

  void it("KDF change: device B changes the KDF only, device A unlocks with the old password and syncs", async () => {
    // The login rate limit allows a burst of ten and one more per minute (per IP); the second account waits it out.
    await pause(62_000);
    await scenario("kdf", second);
  });
});
