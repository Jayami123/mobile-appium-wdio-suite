import { browser } from "@wdio/globals";
import { ADB_DEVICE, scanAll } from "../../../../src/mobile/bitwarden/data-scan.js";
import { BW } from "../../../../src/mobile/bitwarden/screens.js";
import { findRoute, routeLines } from "../../../../src/mobile/bitwarden/server-window.js";
import { sentinel } from "../../../../src/mobile/bitwarden/sentinel.js";
import { kdfChangeBody, passwordChangeBody, passwordKeys } from "../../../../src/mobile/bitwarden/vw-account.js";
import { loadHarnessCrypto } from "../../../../src/mobile/bitwarden/vw-crypto.js";
import { logSince, makeEnv } from "../../support.js";
import { noter, pause, runDir, saveDump } from "../support.js";

/**
 * TEMPORARY DISCOVERY, job p3-bw-l3-disc-c (suite bw-l3-disc-c). Record only, never counted.
 * P3-BW-SYNC-001 (plan D5, revised in round 2). A DISPOSABLE account is registered by this probe (never the seeded one).
 *
 * Device A is the app (signed in with the old password, locked). Device B is the runner's REST client: it changes the master
 * password through POST /api/accounts/password (legacy body, accounts.rs 633 to 690: masterPasswordHash, newMasterPasswordHash,
 * key with the user key re-wrapped under the new key), then the KDF through POST /api/accounts/kdf (accounts.rs 766 to 790:
 * authenticationData and unlockData, salt = the normalised email). Each change resets the security stamp (user.rs 226 to 230).
 * Device A then unlocks with the OLD password (the local copy still holds the old key), presses Sync, and the record holds the
 * server's answer (401 on /api/sync, no 5xx), the vault names after the logout, an adb-root scan of the app data for the item
 * name and for the old password (counts only), and the login with the NEW password.
 *
 * No password value is printed or saved: every dump is scrubbed of the two passwords, and notes carry statuses and counts.
 */

const caseId = "P3-BW-SYNC-001";
const env = makeEnv();
const { client, flows, seed, run } = env;
const dir = runDir("d4-sync-001");
const note = noter(dir);
const email = `p3bw-${env.runId}-disc4@p3.test`;
const oldPw = seed.masterPassword;
const newPw = sentinel(env.runId, "sync001", "new");
const item = sentinel(env.runId, "sync001", "item");
const KDF_NEW = 650_000;
const DATA_DIRS = ["/data/data/com.x8bit.bitwarden", "/data/user_de/0/com.x8bit.bitwarden"];

let current = oldPw;
let registered = false;

/** The password fields a login screen takes: the email step, then the master password. Proven selectors (screens.ts). */
async function loginWith(password: string): Promise<boolean> {
  if (await browser.$(BW.email).isDisplayed()) {
    await flows.type("email", BW.email, email, false);
    await flows.tap("email continue", BW.continue);
  }
  await flows.waitLoginScreen(60_000).catch(() => undefined);
  if (!(await browser.$(BW.masterPassword).isDisplayed())) return false;
  await flows.type("password", BW.masterPassword, password, true);
  await flows.tap("log in", BW.loginWithMasterPassword);
  await pause(4_000);
  return browser
    .$(BW.vaultTitle)
    .isDisplayed()
    .catch(() => false);
}

void describe(`${caseId} discovery d4: master password and KDF changed from the runner, device A stale (record only)`, () => {
  after(async () => {
    if (!registered) return;
    try {
      const session = await client.login(email, current);
      await client.deleteAccount(session, current);
      note("cleanup: the disposable account was deleted");
    } catch {
      note("cleanup: deleting the disposable account failed (labelled, the run id keeps it apart)");
    }
  });

  void it("registers the disposable account, signs device A in with the old password, and locks it", async () => {
    await client.register(email, oldPw);
    registered = true;
    const session = await client.login(email, oldPw);
    await client.createLogin(session, item, "u", "p");
    await flows.signIn(email, env.launch, oldPw);
    await flows.waitVaultList();
    await flows.waitItemListed(item);
    await flows.lockFromOverflow();
    await flows.waitUnlockScreen();
    note("device A is locked with the old password");
  });

  void it("device B changes the master password (POST /api/accounts/password, legacy body)", async () => {
    const crypto = await loadHarnessCrypto();
    const session = await client.login(email, oldPw);
    const keys = passwordKeys(crypto, session.userKey, email, newPw, crypto.DEFAULT_PBKDF2_ITERATIONS);
    const oldHash = await client.masterHash(email, oldPw);
    const res = await client.rawAccountPost(session, "/api/accounts/password", passwordChangeBody(oldHash, keys));
    note(`POST /api/accounts/password: status ${String(res.status)}`);
    if (res.status !== 200) {
      saveDump(dir, "password-change-answer.txt", `status ${String(res.status)}\n${res.text}\n`, [oldPw, newPw]);
      throw new Error(`password change refused, status ${String(res.status)} (answer saved)`);
    }
    current = newPw;
  });

  void it("device B changes the KDF iterations (POST /api/accounts/kdf) with the new password", async () => {
    const crypto = await loadHarnessCrypto();
    const session = await client.login(email, current);
    const body = kdfChangeBody(
      crypto,
      session.userKey,
      email,
      current,
      await client.masterHash(email, current),
      KDF_NEW,
    );
    const res = await client.rawAccountPost(session, "/api/accounts/kdf", body);
    note(`POST /api/accounts/kdf to ${String(KDF_NEW)} iterations: status ${String(res.status)}`);
    if (res.status !== 200) {
      saveDump(dir, "kdf-change-answer.txt", `status ${String(res.status)}\n${res.text}\n`, [oldPw, newPw]);
      throw new Error(`KDF change refused, status ${String(res.status)} (answer saved)`);
    }
  });

  void it("device A unlocks with the OLD password, presses Sync, and the server answers", async () => {
    const since = new Date().toISOString();
    await flows.waitUnlockScreen();
    await flows.type("unlock password (old)", BW.masterPassword, oldPw, true);
    await flows.tap("unlock", BW.unlockButton);
    await pause(4_000);
    const unlocked = await browser
      .$(BW.vaultTitle)
      .isDisplayed()
      .catch(() => false);
    note(`device A unlocked with the old password from its local copy: ${String(unlocked)}`);
    note(`after unlock alert: ${(await flows.alertText()) ?? "none"}`);
    if (unlocked) {
      await flows.syncNowFromSettings();
      await pause(10_000);
    }
    const window = await logSince(since);
    const sync401 = findRoute(window, { method: "GET", path: /^\/api\/sync/, status: 401 }).length;
    const serverErrors = routeLines(window).filter((r) => r.status >= 500).length;
    const sync = routeLines(window).filter((r) => r.path.startsWith("/api/sync"));
    note(
      `GET /api/sync from the app: ${sync.map((r) => String(r.status)).join(",") || "none"}; 401 on sync ${String(sync401)}; 5xx ${String(serverErrors)}`,
    );
    const source = await flows.pageSource();
    saveDump(dir, "after-sync-source.xml", source, [oldPw, newPw]);
    note(
      `after Sync: login screen ${String(await flows.loginScreenShown())}, item name in the page source ${String(source.includes(item))}`,
    );
  });

  void it("adb-root scan of the app data after the logout (counts only), then the NEW password", async () => {
    const hits = await scanAll(ADB_DEVICE, DATA_DIRS, { item, oldPw });
    for (const [label, files] of Object.entries(hits)) {
      note(
        `data scan ${label}: ${String(files.length)} file(s) with a hit, ${String(files.reduce((n, f) => n + f.count, 0))} occurrence(s)`,
      );
    }
    const since = new Date().toISOString();
    const reached = await loginWith(newPw);
    note(`login with the NEW password reached the vault: ${String(reached)}`);
    const window = await logSince(since);
    const tokens = findRoute(window, { method: "POST", path: /^\/identity\/connect\/token$/ });
    note(`token requests after the new password: ${tokens.map((t) => String(t.status)).join(",") || "none"}`);
    run.log("SYNC-001 discovery finished; the verdict is read from the notes");
  });
});
