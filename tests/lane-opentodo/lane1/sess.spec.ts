import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { shell } from "../../../src/oracles/adb.js";
import { waitForeground } from "../../../src/mobile/opentodo/foreground.js";
import {
  closeKit,
  login,
  openApp,
  openKit,
  signInShown,
  sleep,
  withCase,
  type Kit,
} from "../../../src/mobile/opentodo/kit.js";
import { OTX } from "../../../src/mobile/opentodo/lane1-screens.js";
import { errorCode } from "../../../src/mobile/opentodo/rest.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { positiveControl, seedTask, waitGone } from "./helpers.js";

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
