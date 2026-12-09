import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { alertAccept, normaliseQuotes } from "../../../src/mobile/bitwarden/alert.js";
import { textContains } from "../../../src/mobile/bitwarden/flows.js";
import { BW } from "../../../src/mobile/bitwarden/screens.js";
import { findRoute } from "../../../src/mobile/bitwarden/server-window.js";
import { sentinel } from "../../../src/mobile/bitwarden/sentinel.js";
import { readAppIdentity } from "../../../src/mobile/pins.js";
import { shell } from "../../../src/oracles/adb.js";
import { logSince, makeEnv } from "../support.js";
import { deleteDisposable, noter, pause, runDir, saveDump, waitVaultTitle } from "./support.js";

/**
 * P3-BW-SYNC-002: edit in the app after the item was trashed or deleted elsewhere (lane 3, promoted from discovery job f).
 * Protection (guard). Oracle, as in the case list, with the observed behaviour of CI run 47753643445 asserted:
 *   (a) trashed elsewhere: the app's Save of the edited name is refused by the server (PUT 400, "out of date"), X stays in the
 *       trash after the Save, no cipher with the app's name exists, and after the runner's restore X is back with its ORIGINAL name;
 *   (b) permanently deleted elsewhere: the save is refused with the server's "does not exist" error, X is not recreated, the
 *       app stays in the foreground with its process alive, and no two ciphers share a name.
 * After one Sync the app's Logins list agrees with GET /api/ciphers (names compared, the run's sentinel names only).
 * Each test registers its own disposable account (the seeded account is never touched) and deletes it in `after`; a
 * failed cleanup fails the case. The error alert is dismissed with the button label read from the same dump (alert.ts).
 */

const caseId = "P3-BW-SYNC-002";
const env = makeEnv();
const { client, flows, seed } = env;
const dir = runDir("sync-002");
const note = noter(dir);
const pw = seed.masterPassword;
const pkg = readAppIdentity(process.cwd(), "bitwarden").appPackage;

interface Account {
  email: string;
  created: boolean;
}

/** Dismisses the error alert with the label read from the page source of the same step, then leaves the edit screen. */
async function dismissAlert(label: string, scrubNote: string): Promise<void> {
  const xml = await flows.pageSource();
  saveDump(dir, `${label}-alert.xml`, xml, [pw]);
  const accept = alertAccept(xml);
  assert.ok(accept !== undefined, `${scrubNote}: no accept button in the alert's dump`);
  // Tapped by the label the same dump carries (the "Okay" node at the button's bounds); the button's resource id (proven,
  // screens.ts BW.alertOkay) is the fallback when no label sits at those bounds.
  const selector =
    accept.label === undefined ? BW.alertOkay : `android=new UiSelector().description(${JSON.stringify(accept.label)})`;
  await flows.tap("alert accept", selector);
  await pause(1_000);
  note(`${scrubNote}: alert dismissed with the button label read from the dump`);
  await flows.leaveToTabs();
}

/** One Sync, then the Logins list (proven selector), and the names it shows, for comparing with GET /api/ciphers. */
async function syncAndReadList(names: readonly string[]): Promise<{ shown: string[] }> {
  await flows.syncNowFromSettings();
  await pause(8_000);
  // The vault tab returns to the vault, which is either the root ("My vault") or the Logins list the app was on before
  // (the app keeps its last sub-list: the round 7 run waited for "My vault" on a Logins page and timed out). Both are the
  // vault screen; the wait accepts either, and names the title it last saw if neither appears.
  await flows.tap("vault tab", BW.vaultTab);
  const title = await waitVaultTitle();
  if (
    title === "My vault" &&
    (await browser
      .$(BW.loginFilter)
      .isDisplayed()
      .catch(() => false))
  )
    await flows.tap("login type list", BW.loginFilter);
  await pause(1_000);
  const xml = await flows.pageSource();
  saveDump(dir, "list-after-sync.xml", xml, [pw]);
  const shown = names.filter((n) => xml.includes(n));
  return { shown };
}

void describe(`${caseId} edit after the item was trashed or deleted elsewhere (guard)`, () => {
  let account: Account = { email: "", created: false };

  after(async () => {
    // Always runs; a failed cleanup throws and fails the case.
    if (!account.created) return;
    await deleteDisposable(client, account.email, pw);
    note("cleanup: the disposable account was deleted");
  });

  void it("(a) X is trashed elsewhere: the stale save is refused, X stays in the trash, and the restore brings the original name back", async () => {
    const xaOrig = sentinel(env.runId, "sync002", "xaorig");
    const xaApp = sentinel(env.runId, "sync002", "xaapp");
    account = { email: `p3bw-${env.runId}-sync002a@p3.test`, created: false };
    await client.register(account.email, pw);
    account.created = true;
    const runner = await client.login(account.email, pw);
    const idA = await client.createLogin(runner, xaOrig, "u", "p");

    await flows.signIn(account.email, env.launch, pw);
    await flows.waitVaultList();
    await flows.waitItemListed(xaOrig);
    await flows.tap("open item", textContains(xaOrig));
    await flows.waitItemView();
    await flows.tap("edit", BW.itemEdit);
    await pause(2_000);
    await browser.$(BW.itemName).clearValue();
    await flows.type("item name", BW.itemName, xaApp, false);

    assert.equal(await client.softDeleteCipher(runner, idA), 200, "the runner's trash was refused (harness)");
    const since = new Date().toISOString();
    await flows.tap("item save", BW.itemSave);
    await pause(8_000);
    const puts = findRoute(await logSince(since), { method: "PUT", path: /^\/api\/ciphers\/[^/]+$/ });
    assert.ok(puts.length >= 1, "the app's save did not reach the server");
    assert.ok(
      puts.every((p) => p.status === 400),
      `the stale save was not refused: ${puts.map((p) => String(p.status)).join(",")}`,
    );
    await dismissAlert("a-save", "(a) save refused");

    const trashed = await client.rawCipher(runner, "GET", idA);
    const deletedDate = (JSON.parse(trashed.text) as Record<string, unknown>)["deletedDate"];
    assert.ok(deletedDate !== null && deletedDate !== undefined, "X left the trash after the app's save");
    assert.equal(
      (await client.listCiphers(runner)).some((c) => c.name === xaApp),
      false,
      "a cipher holds the app's name",
    );
    note("(a) after the save: the server refused the stale PUT, X is in the trash, no cipher has the app's name");

    assert.equal(await client.restoreCipher(runner, idA), 200, "the runner's restore was refused (harness)");
    const names = (await client.listCiphers(runner)).map((c) => c.name);
    assert.ok(names.includes(xaOrig), "after the restore X does not carry its original name");
    assert.equal(names.includes(xaApp), false, "after the restore a cipher holds the app's name");
    note("(a) after the restore: X is out of the trash with its original name");

    const listed = await syncAndReadList([xaOrig, xaApp]);
    const serverShown = [xaOrig, xaApp].filter((n) => names.includes(n));
    assert.deepEqual(listed.shown, serverShown, "the app's list and GET /api/ciphers disagree after one Sync");
  });

  void it("(b) X is deleted elsewhere: the save is refused as nonexistent, X is not recreated, the app stays alive", async () => {
    const xbOrig = sentinel(env.runId, "sync002", "xborig");
    const xbApp = sentinel(env.runId, "sync002", "xbapp");
    account = { email: `p3bw-${env.runId}-sync002b@p3.test`, created: false };
    await client.register(account.email, pw);
    account.created = true;
    const runner = await client.login(account.email, pw);
    const idB = await client.createLogin(runner, xbOrig, "u", "p");

    await flows.signIn(account.email, env.launch, pw);
    await flows.waitVaultList();
    await flows.waitItemListed(xbOrig);
    await flows.tap("open item", textContains(xbOrig));
    await flows.waitItemView();
    await flows.tap("edit", BW.itemEdit);
    await pause(2_000);
    await browser.$(BW.itemName).clearValue();
    await flows.type("item name", BW.itemName, xbApp, false);

    assert.equal(
      (await client.rawCipher(runner, "DELETE", idB)).status,
      200,
      "the runner's delete was refused (harness)",
    );
    const since = new Date().toISOString();
    await flows.tap("item save", BW.itemSave);
    await pause(8_000);
    const puts = findRoute(await logSince(since), { method: "PUT", path: /^\/api\/ciphers\/[^/]+$/ });
    assert.ok(
      puts.length >= 1 && puts.every((p) => p.status === 400),
      `the save of a deleted item was not refused: ${puts.map((p) => String(p.status)).join(",") || "none"}`,
    );
    // The refusal is read from the alert's content node and compared with the quote mark folded (the recorded text is
    // "Cipher doesn't exist", with an apostrophe; a typographic apostrophe must match too).
    const content = normaliseQuotes(
      await browser
        .$(BW.alertContent)
        .getText()
        .catch(() => ""),
    );
    note(`(b) refusal text (content node): ${content.slice(0, 80)}`);
    assert.match(content, /doesn't exist|does not exist/, "the refusal does not name the missing cipher");
    await dismissAlert("b-save", "(b) save refused");

    const foreground = await browser.getCurrentPackage();
    assert.equal(foreground, pkg, "the app is not in the foreground after the refused save");
    const alive = (await shell(`pidof ${pkg} || true`)).trim();
    assert.notEqual(alive, "", "the app process is not alive after the refused save");

    const names = (await client.listCiphers(runner)).map((c) => c.name);
    assert.equal(names.filter((n) => n === xbApp).length, 0, "X_b was recreated under the app's name");
    assert.equal(names.filter((n) => n === xbOrig).length, 0, "X_b was recreated under its original name");
    const dupes = names.filter((n, i) => n.startsWith(`p3bw-${env.runId}-sync002`) && names.indexOf(n) !== i);
    assert.deepEqual(dupes, [], "two ciphers share a sentinel name");

    const listed = await syncAndReadList([xbOrig, xbApp]);
    assert.deepEqual(listed.shown, [], "the app still lists a name the server no longer holds");
    note("(b) after one Sync: the app lists neither sentinel name, as GET /api/ciphers does");
  });
});
