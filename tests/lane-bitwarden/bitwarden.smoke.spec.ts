import { strict as assert } from "node:assert";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { BW, BW_HANDLERS, signInSteps } from "../../src/mobile/bitwarden/screens.js";
import { recordScreenCapture } from "../../src/mobile/bitwarden/screen-capture.js";
import { sentinel, sweep } from "../../src/mobile/bitwarden/sentinel.js";
import { checkTokenGrant } from "../../src/mobile/bitwarden/server-log.js";
import { findRoute } from "../../src/mobile/bitwarden/server-window.js";
import { waitReady } from "../../src/mobile/ready.js";
import { cipherStore, logSince, makeEnv, pollUntil, sweepSeeded } from "./support.js";

/**
 * P3-BW-SMOKE-001 (the promoted spike): Bitwarden Android logs in to the harness Vaultwarden over https as the seeded account,
 * reaches the empty vault (every spike assertion, gates G0 to G6 in docs/evidence/p3-bw-spike.md), then creates one login item
 * with run-unique name, username and password sentinels, locks, unlocks with the master password and sees the item.
 * Server side: the token grant in the window, the cipher-create POST => 200 (Vaultwarden ciphers.rs line 384; the log names
 * the route template, evidence run 47577930959), and REST as the seeded user: exactly one cipher whose decrypted name equals
 * the sentinel. FLAG_SECURE is accepted product behaviour: the page source is the evidence, never a screenshot.
 */
void describe("P3-BW-SMOKE-001 Bitwarden: login, create an item, lock, unlock", () => {
  const env = makeEnv();
  const { run, seed, flows } = env;
  const name = sentinel(env.runId, "smoke001", "name");
  const username = sentinel(env.runId, "smoke001", "user");
  const password = sentinel(env.runId, "smoke001", "pw");

  after(async () => {
    await sweepSeeded(env, "P3-BW-SMOKE-001");
  });

  void it("logs in, creates the item, locks, unlocks, and the server agrees", async () => {
    assert.equal(new URL(seed.publicHttpsUrl).protocol, "https:", "the harness address must be https");
    const runDir = join(process.cwd(), "artifacts", "bitwarden", "run");
    const windowStart = new Date().toISOString();

    await run.step(browser, {
      name: "launch",
      run: async () => {
        await env.launch();
        return "launched";
      },
    });
    for (const step of signInSteps(browser, seed, { handlers: run.watch(BW_HANDLERS), log: run.log })) {
      await run.step(browser, step);
      if (step.name === "welcome-log-in") await recordScreenCapture(browser, runDir, "login-screen", run.log);
    }

    // The spike's vault-list assertions: title, add-item control, vault tab.
    for (const [what, selector] of [
      ["vault title", BW.vaultTitle],
      ["add item control", BW.vaultAddItem],
      ["vault tab", BW.vaultTab],
    ] as const) {
      const shown = await waitReady(browser, async () => browser.$(selector).isDisplayed(), {
        what: `${what} displayed`,
        timeoutMs: 90_000,
      });
      assert.equal(shown, true, `${what} is not displayed`);
    }
    await recordScreenCapture(browser, runDir, "vault-list", run.log);

    // The app's own token grant, checked before the runner logs in (the runner's grants share this log and this IP).
    const grant = await checkTokenGrant(windowStart);
    assert.equal(grant.ok, true, grant.error ?? "SERVER-SIDE: the token grant check failed");

    await run.step(browser, {
      name: "create-item",
      run: async () => {
        await flows.createLogin(name, username, password);
        await flows.waitItemListed(name);
        return "item created and listed";
      },
    });
    await run.step(browser, {
      name: "lock",
      run: async () => {
        await flows.backToVaultRoot();
        await flows.lockFromOverflow();
        await flows.waitUnlockScreen();
        assert.equal(
          (await flows.pageSource()).includes(name),
          false,
          "the item name is in the page source while locked",
        );
        return "unlock screen shown, item name absent";
      },
    });
    await run.step(browser, {
      name: "unlock",
      run: async () => {
        await flows.typeUnlock(seed.masterPassword);
        await flows.waitVaultList(60_000);
        await flows.waitItemListed(name);
        return "vault list with the item";
      },
    });

    // Server side. The window goes to the artifacts and is redacted before upload.
    const window = await logSince(windowStart);
    writeFileSync(join(runDir, "vaultwarden-window.log"), window, "utf8");
    // Observed in run 47615338205: the app creates a login with `POST /api/ciphers/create` (handler post_ciphers_create), not
    // `POST /api/ciphers`; both are Vaultwarden routes (ciphers.rs). The route the app used is pinned.
    const created = findRoute(window, { method: "POST", path: /^\/api\/ciphers\/create$/, status: 200 });
    assert.equal(created.length, 1, "SERVER-SIDE: expected exactly one POST /api/ciphers/create => 200 in the window");
    const session = await env.session(seed.email, seed.masterPassword);
    const owned = await pollUntil(
      "the item on the server",
      async () => {
        const list = (await env.client.listCiphers(session)).filter((c) => c.name === name);
        return list.length > 0 ? list : undefined;
      },
      20_000,
    );
    assert.equal(owned.length, 1, "exactly one cipher carries the sentinel name");
    assert.equal((await env.client.listCiphers(session)).length, 1, "the vault holds exactly one cipher");
    run.log(
      `overlays closed, in order: ${run.fired.join(", ") || "none"}; cipher key present: ${String(owned[0]?.hasCipherKey)}`,
    );
    await sweep(cipherStore(env, session), env.runId, "P3-BW-SMOKE-001");
  });
});
