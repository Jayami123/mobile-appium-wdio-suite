import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { shell } from "../../../src/oracles/adb.js";
import { sentinelPresent } from "../../../src/mobile/opentodo/data-scan.js";
import { waitForeground } from "../../../src/mobile/opentodo/foreground.js";
import {
  closeKit,
  login,
  openApp,
  openKit,
  scanData,
  signInShown,
  sleep,
  withCase,
  type Kit,
} from "../../../src/mobile/opentodo/kit.js";
import { OTX } from "../../../src/mobile/opentodo/lane1-screens.js";
import { errorCode } from "../../../src/mobile/opentodo/rest.js";
import { OT } from "../../../src/mobile/opentodo/screens.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { positiveControl, restart, seedTask, waitGone } from "./helpers.js";

/**
 * OpenTodo lane 1, group ot-l1-sess: P3-OT-SESS-001 and P3-OT-SESS-003. The owner is on the device. Sign-out-everywhere
 * revokes the owner's API tokens, so the cases use cookie sessions made by login (the password still works).
 * Documented rules: threat-model.md:195 (a revoked device removes its local copy on its next contact), :203 (the wipe
 * needs the HMAC the device's key matches).
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

const seed = (c: Parameters<typeof seedTask>[1], n: string): Promise<string> => seedTask(kit, c, n);

describe("P3-OT-SESS-001 sign out everywhere removes the local copy on the next contact", () => {
  for (const mode of ["open", "background"] as const) {
    it(`ends the session while the app is ${mode}`, async () => {
      await withCase(kit, "P3-OT-SESS-001", async (c) => {
        const title = await seed(c, mode);
        await openApp(browser, kit, "owner");
        await waitReady(browser, async () => (await browser.$(OTX.task(title)).isDisplayed()) || undefined, {
          what: "the seeded title on screen",
          timeoutMs: 60_000,
        });
        const positive = await positiveControl(kit, title);
        if (mode === "background") {
          await shell("input keyevent 3");
          await sleep(3000);
        }
        const session = await login(kit, "owner");
        assert.equal((await session.reauth()).status, 200, "reauth");
        const out = await session.signOutEverywhere();
        assert.equal(out.status, 204, `sign-out-everywhere answered ${String(out.status)} (${errorCode(out.body)})`);
        if (mode === "background") {
          await shell(`am start -n ${kit.app.appPackage}/${kit.app.appActivity}`);
          await waitForeground(browser, kit.app.appPackage, 60_000);
        }
        await signInShown(browser, 120_000, `sign out everywhere, app ${mode}`);
        await waitGone(kit, title, positive);
        const widget = (await shell(`dumpsys appwidget | grep -c "${kit.app.appPackage}"; true`)).trim();
        kit.run.log(
          `widget: appwidget lines naming the package ${widget}; no widget placed, not checked (decision D14)`,
        );
      });
    });
  }
});

describe("P3-OT-SESS-003 a forged revoked answer wipes nothing", () => {
  // threat-model.md:203: the device wipes only when the answer carries the HMAC its own key makes. Neither forged answer
  // below carries one. Variant 1 adds a bogus `revoked` value to the real answer; variant 2 is the full revoked shape.
  const variants = [
    { name: "a patched answer with no revoked field (control)", authenticated: true, control: true },
    { name: "a bogus revoked value on the real answer", authenticated: true, control: false },
    { name: "the full revoked answer shape without a valid HMAC", authenticated: false, control: false },
  ] as const;
  for (const variant of variants) {
    it(`keeps the tasks and the data directory with ${variant.name}`, async () => {
      await withCase(kit, "P3-OT-SESS-003", async (c) => {
        const title = await seed(c, variant.control ? "0" : variant.authenticated ? "1" : "2");
        await openApp(browser, kit, "owner");
        await waitReady(browser, async () => (await browser.$(OTX.task(title)).isDisplayed()) || undefined, {
          what: "the seeded title on screen",
          timeoutMs: 60_000,
        });
        const positive = await positiveControl(kit, title);
        c.cleanup.add("proxy forge", () => {
          kit.proxy.patch(undefined);
          kit.proxy.forge(undefined);
          return Promise.resolve();
        });
        const bogus = "0".repeat(64);
        if (variant.authenticated) {
          kit.proxy.patch({
            method: "GET",
            path: "/api/v1/auth/status",
            set: variant.control ? {} : { revoked: bogus },
          });
        } else {
          kit.proxy.forge({
            method: "GET",
            path: "/api/v1/auth/status",
            status: 200,
            body: JSON.stringify({ authenticated: false, revoked: bogus }),
          });
        }
        const from = kit.proxy.entries.length;
        await restart(browser, kit);
        await waitReady(
          browser,
          () => Promise.resolve(kit.proxy.entries.slice(from).some((e) => e.action === "forge") ? true : undefined),
          { what: "the app asks the forged status route", timeoutMs: 60_000, intervalMs: 2000 },
        );
        await sleep(15_000);
        await kit.run.snapshot(
          browser,
          `after-forged-status-${variant.control ? "0" : variant.authenticated ? "1" : "2"}`,
        );
        const signInShownNow = await browser.$(OT.signIn).isExisting();
        kit.run.log(`sign-in shown after the forged answer: ${String(signInShownNow)}`);
        kit.run.log(
          `proxy: ${kit.proxy.entries
            .slice(from)
            .filter((e) => e.path.startsWith("/api/v1/auth/status"))
            .map((e) => `${String(e.status)} ${e.action}`)
            .join(", ")}`,
        );
        if (variant.authenticated) {
          assert.equal(signInShownNow, false, "no sign-out after a bogus revoked value on a real answer");
          assert.equal(await browser.$(OT.openMenu).isDisplayed(), true, "the task list is still shown");
        }
        const after = await scanData(kit, [title]);
        if (positive) assert.equal(sentinelPresent(after, title), true, "the data directory must be intact");
        else kit.run.log("data-directory intactness NOT concluded: the sentinel was not visible in plaintext before");
      });
    });
  }
});
