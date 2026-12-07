import { browser } from "@wdio/globals";
import { BW } from "../../../../src/mobile/bitwarden/screens.js";
import { findRoute } from "../../../../src/mobile/bitwarden/server-window.js";
import { sentinel } from "../../../../src/mobile/bitwarden/sentinel.js";
import { textContains } from "../../../../src/mobile/bitwarden/flows.js";
import type { VwSession } from "../../../../src/mobile/bitwarden/vw-api.js";
import { logSince, makeEnv, sweepSeeded } from "../../support.js";
import { noter, pause, runDir, saveDump } from "../support.js";

/**
 * TEMPORARY DISCOVERY, job p3-bw-l3-disc-c (suite bw-l3-disc-c). Record only, never counted.
 * Groundwork for P3-BW-SYNC-001 and P3-BW-SYNC-002 (plan D5, D6). Device A is the app; the runner is device B (the REST client).
 *
 * SYNC-001: the password and KDF routes are called with an EMPTY body, so the server's 400 names the fields it needs. That
 * answer is the only body-shape source in this repo and in the pinned sources read so far (the Vaultwarden clone is not
 * reachable from this session), so the full change is not sent in this round. No account state changes here.
 *
 * SYNC-002 (b) only: device A opens the edit screen of item Y, the runner permanently deletes Y through the REST client
 * (DELETE /api/ciphers/<id>, the route already used by the cleanup helper), then the app presses Save. The Save tap and
 * the edit and item-row selectors are the ones lane 1 RACE-001 uses (screens.ts: itemSave, itemEdit). SYNC-002 (a), the
 * soft delete to trash, needs a route that is not in this repo: not run, labelled.
 */

const caseId = "P3-BW-SYNC-001";
const env = makeEnv();
const { client, flows, seed, run } = env;
const dir = runDir("d4-sync");
const note = noter(dir);
const email = `p3bw-${env.runId}-disc4@p3.test`;
const itemY = sentinel(env.runId, "sync002", "y");

void describe(`${caseId} discovery d4: the password and KDF routes, and the permanent delete (record only)`, () => {
  let userD: VwSession | undefined;

  after(async () => {
    if (userD !== undefined) {
      try {
        await client.deleteAccount(userD, seed.masterPassword);
        note("cleanup: the device-B user was deleted");
      } catch {
        note("cleanup: deleting the device-B user failed (labelled, the run id keeps it apart)");
      }
    }
    await sweepSeeded(env, caseId);
  });

  void it("device A locked, then the runner's empty-body calls to the password and KDF routes", async () => {
    await client.register(email, seed.masterPassword);
    userD = await env.session(email, seed.masterPassword);
    await client.createLogin(userD, itemY, "u", "p");
    note("device-B user registered and holds one item (name is a sentinel, id not recorded)");

    await flows.signIn(email, env.launch);
    await flows.waitVaultList();
    await flows.waitItemListed(itemY);
    await flows.lockFromOverflow();
    await flows.waitUnlockScreen();
    note("device A is locked; the password and KDF calls come next, from the runner");

    const pwCall = await client.rawAccountPost(userD, "/api/accounts/password", {});
    saveDump(dir, "password-empty-body.txt", `status ${String(pwCall.status)}\n${pwCall.text}\n`, []);
    note(
      `POST /api/accounts/password with an empty body: status ${String(pwCall.status)}, body saved (field names only matter)`,
    );
    const kdfCall = await client.rawAccountPost(userD, "/api/accounts/kdf", {});
    saveDump(dir, "kdf-empty-body.txt", `status ${String(kdfCall.status)}\n${kdfCall.text}\n`, []);
    note(`POST /api/accounts/kdf with an empty body: status ${String(kdfCall.status)}, body saved`);
    note("SYNC-001 full change not sent this round: the body shape is read from these answers in round 2");
    run.log("SYNC-001 stopped at the body shape, as planned");
  });

  void it("SYNC-002 (b): device A's edit screen, the runner deletes the item permanently, then Save", async () => {
    if (userD === undefined) throw new Error("the device-B user was not created (harness)");
    await flows.waitUnlockScreen();
    await flows.type("unlock password", BW.masterPassword, seed.masterPassword, true);
    await flows.tap("unlock", BW.unlockButton);
    await flows.waitVaultList();
    await flows.waitItemListed(itemY);
    await flows.tap("open item", textContains(itemY));
    await flows.waitItemView();
    await flows.tap("edit", BW.itemEdit);
    await pause(2_000);
    note(`edit screen texts before the runner's delete: ${await flows.screenTexts()}`);

    const since = new Date().toISOString();
    const listed = await client.listCiphers(userD);
    const target = listed.find((c) => c.name === itemY);
    if (target === undefined) throw new Error("the item is not on the server (harness)");
    await client.deleteCipher(userD, target.id);
    note("the runner permanently deleted the item (status 200, the route is the cleanup helper's)");

    await flows.tap("item save", BW.itemSave);
    await pause(8_000);
    note(`after Save, screen texts: ${await flows.screenTexts()}`);
    const alert = await flows.alertText();
    note(`after Save, alert ${alert ?? "none"}`);
    const window = await logSince(since);
    const puts = findRoute(window, { method: "PUT", path: /^\/api\/ciphers\/[^/]+$/ });
    note(`PUT /api/ciphers/<id> from the app: ${puts.map((p) => String(p.status)).join(",") || "none"}`);
    saveDump(dir, "after-save-source.xml", await flows.pageSource(), [seed.masterPassword]);
    note(`SYNC-002 (a), trash then edit: not run, the soft-delete route is not proven in this repo`);
    note(`SYNC-002 browser ${await browser.getCurrentPackage()}`);
  });
});
