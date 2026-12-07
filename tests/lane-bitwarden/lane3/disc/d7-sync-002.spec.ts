import { browser } from "@wdio/globals";
import { BW } from "../../../../src/mobile/bitwarden/screens.js";
import { textContains } from "../../../../src/mobile/bitwarden/flows.js";
import { findRoute } from "../../../../src/mobile/bitwarden/server-window.js";
import { sentinel } from "../../../../src/mobile/bitwarden/sentinel.js";
import type { VwSession } from "../../../../src/mobile/bitwarden/vw-api.js";
import { logSince, makeEnv } from "../../support.js";
import { noter, pause, runDir, saveDump } from "../support.js";

/**
 * TEMPORARY DISCOVERY, job p3-bw-l3-disc-f (suite bw-l3-disc-f). Record only, never counted.
 * P3-BW-SYNC-002 (plan D6, revised in round 2). A DISPOSABLE account with two items, X_a and X_b.
 *
 * (a) Soft delete: device A opens the edit screen of X_a and changes its name; the runner moves X_a to the trash
 * (PUT /api/ciphers/<id>/delete, ciphers.rs 1590); device A presses Save; the runner restores X_a (PUT .../restore, 1680).
 * The record holds the Save answer (the PUT status), whether X_a keeps deleted_at while it is in the trash after the Save
 * (source: put_cipher does not touch deleted_at, ciphers.rs 723 to 751, the writers are 1921 and 2007), the name the server
 * holds, the duplicates by name, and the app's Logins list after one Sync against GET /api/ciphers.
 * (b) Permanent delete: device A opens the edit screen of X_b and changes its name; the runner deletes X_b (DELETE, 1602);
 * device A presses Save; the record says whether X_b comes back and whether any cipher with the app's name exists.
 *
 * Selectors are the proven ones (screens.ts: item row, edit, item name entry, Save, Logins filter, Sync). No password is
 * changed here. Every dump is scrubbed of the account password.
 */

const caseId = "P3-BW-SYNC-002";
const env = makeEnv();
const { client, flows, seed, run } = env;
const dir = runDir("d7-sync-002");
const note = noter(dir);
const email = `p3bw-${env.runId}-disc7@p3.test`;
const pw = seed.masterPassword;
const xaOrig = sentinel(env.runId, "sync002", "xa-orig");
const xaApp = sentinel(env.runId, "sync002", "xa-app");
const xbOrig = sentinel(env.runId, "sync002", "xb-orig");
const xbApp = sentinel(env.runId, "sync002", "xb-app");

/** The server's view: the ids and names of ciphers with one name (decrypted by the REST client). */
async function byName(session: VwSession, name: string): Promise<string[]> {
  return (await client.listCiphers(session)).filter((c) => c.name === name).map((c) => c.id);
}

/** Whether the raw cipher carries a deleted date (the trash flag), read from the server's JSON. Never a value. */
async function trashed(session: VwSession, id: string): Promise<string> {
  const res = await client.rawCipher(session, "GET", id);
  if (res.status !== 200) return `GET status ${String(res.status)}`;
  const data = JSON.parse(res.text) as Record<string, unknown>;
  return data["deletedDate"] === null || data["deletedDate"] === undefined ? "not in the trash" : "in the trash";
}

async function editName(original: string, replacement: string): Promise<void> {
  await flows.waitItemListed(original);
  await flows.tap("open item", textContains(original));
  await flows.waitItemView();
  await flows.tap("edit", BW.itemEdit);
  await pause(2_000);
  await browser.$(BW.itemName).clearValue();
  await flows.type("item name", BW.itemName, replacement, false);
}

void describe(`${caseId} discovery d7: edit after trash and after permanent delete (record only)`, () => {
  let session: VwSession | undefined;

  after(async () => {
    if (session === undefined) return;
    try {
      await client.deleteAccount(session, pw);
      note("cleanup: the disposable account was deleted");
    } catch {
      note("cleanup: deleting the disposable account failed (labelled, the run id keeps it apart)");
    }
  });

  void it("registers the disposable account with two items, and device A signs in", async () => {
    await client.register(email, pw);
    session = await client.login(email, pw);
    await client.createLogin(session, xaOrig, "u", "p");
    await client.createLogin(session, xbOrig, "u", "p");
    await flows.signIn(email, env.launch, pw);
    await flows.waitVaultList();
    await flows.waitItemListed(xaOrig);
  });

  void it("(a) soft delete: edit X_a on device A, the runner trashes it, Save, then the runner restores it", async () => {
    if (session === undefined) throw new Error("the disposable account was not created (harness)");
    await editName(xaOrig, xaApp);
    const idA = (await byName(session, xaOrig))[0] ?? (await byName(session, xaApp))[0];
    if (idA === undefined) throw new Error("X_a is not on the server (harness)");
    note(`runner: trash X_a, status ${String(await client.softDeleteCipher(session, idA))}`);
    note(`runner: X_a after the trash: ${await trashed(session, idA)}`);

    const since = new Date().toISOString();
    await flows.tap("item save", BW.itemSave);
    await pause(8_000);
    const window = await logSince(since);
    const puts = findRoute(window, { method: "PUT", path: /^\/api\/ciphers\/[^/]+$/ });
    note(`app Save of the trashed X_a: PUT statuses ${puts.map((p) => String(p.status)).join(",") || "none"}`);
    note(`app after Save: alert ${(await flows.alertText()) ?? "none"}`);
    note(`X_a after the app's Save: ${await trashed(session, idA)}`);
    note(
      `server names after Save: app name ${String((await byName(session, xaApp)).length)}, original ${String((await byName(session, xaOrig)).length)}`,
    );
    saveDump(dir, "a-after-save.xml", await flows.pageSource(), [pw]);

    note(`runner: restore X_a, status ${String(await client.restoreCipher(session, idA))}`);
    note(`X_a after the restore: ${await trashed(session, idA)}`);
    await flows.leaveToTabs();
    await flows.syncNowFromSettings();
    await pause(8_000);
    await flows.backToVaultRoot();
    await flows.waitItemListed(xbOrig).catch(() => undefined);
    const appSource = await flows.pageSource();
    note(
      `after one Sync: app list shows the app name ${String(appSource.includes(xaApp))}, the original name ${String(appSource.includes(xaOrig))}`,
    );
    const serverNames = (await client.listCiphers(session)).map((c) => c.name);
    note(
      `GET /api/ciphers after one Sync: ${String(serverNames.filter((n) => n === xaApp || n === xaOrig).length)} cipher(s) named as X_a`,
    );
    saveDump(dir, "a-after-sync.xml", appSource, [pw]);
  });

  void it("(b) permanent delete: edit X_b on device A, the runner deletes it, then Save", async () => {
    if (session === undefined) throw new Error("the disposable account was not created (harness)");
    await editName(xbOrig, xbApp);
    const idB = (await byName(session, xbOrig))[0];
    if (idB === undefined) throw new Error("X_b is not on the server (harness)");
    note(
      `runner: permanently delete X_b, status ${String(await client.rawCipher(session, "DELETE", idB).then((r) => r.status))}`,
    );

    const since = new Date().toISOString();
    await flows.tap("item save", BW.itemSave);
    await pause(8_000);
    const window = await logSince(since);
    const puts = findRoute(window, { method: "PUT", path: /^\/api\/ciphers\/[^/]+$/ });
    note(`app Save of the deleted X_b: PUT statuses ${puts.map((p) => String(p.status)).join(",") || "none"}`);
    note(
      `app after Save: alert ${(await flows.alertText()) ?? "none"}, foreground ${await browser.getCurrentPackage()}`,
    );
    note(
      `server ciphers named as X_b after Save: app name ${String((await byName(session, xbApp)).length)}, original ${String((await byName(session, xbOrig)).length)}`,
    );
    saveDump(dir, "b-after-save.xml", await flows.pageSource(), [pw]);
    note("the record above is the verdict input: X_b stays deleted when both counts are 0");
    run.log("SYNC-002 discovery finished; the verdict is read from the notes");
  });
});
