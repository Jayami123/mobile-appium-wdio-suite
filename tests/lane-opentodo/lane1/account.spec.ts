import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { shell } from "../../../src/oracles/adb.js";
import { sentinelPresent } from "../../../src/mobile/opentodo/data-scan.js";
import {
  closeKit,
  login,
  openApp,
  openKit,
  scanData,
  sleep,
  withCase,
  type Kit,
} from "../../../src/mobile/opentodo/kit.js";
import { OTX } from "../../../src/mobile/opentodo/lane1-screens.js";
import { errorCode } from "../../../src/mobile/opentodo/rest.js";
import { OT } from "../../../src/mobile/opentodo/screens.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { tapOn } from "../../../src/mobile/typing.js";
import { alarms, positiveControl, restart, seedTask, waitGone } from "./helpers.js";

/**
 * OpenTodo lane 1, group ot-l1-account: P3-OT-SESS-004 and P3-OT-SESS-005. The owner is on the device. Documented rules:
 * threat-model.md:216 (a password change only signs the other devices out; the device keeps its local copy) and
 * MainActivity.kt:728 forgetServer() for Change server.
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

const seed = (c: Parameters<typeof seedTask>[1], n: string): Promise<string> => seedTask(kit, c, n);

describe("P3-OT-SESS-004 a password change ends the old session but the device keeps its local copy", () => {
  it("answers 401 to the old session and records what the device does", async () => {
    await withCase(kit, "P3-OT-SESS-004", async (c) => {
      const user = kit.seed.users.owner;
      const title = await seed(c, "1");
      const old = await login(kit, "owner");
      await openApp(browser, kit, "owner");
      await waitReady(browser, async () => (await browser.$(OTX.task(title)).isDisplayed()) || undefined, {
        what: "the seeded title on screen",
        timeoutMs: 60_000,
      });
      const positive = await positiveControl(kit, title);
      // The new password holds the seeded one, so the redaction of seeded values covers it. It is never logged.
      const next = `${user.password}-p3ot`;
      c.cleanup.add("restore the owner password", async () => {
        const probe = await kit.rest.request("POST", "/api/v1/auth/login", undefined, {
          email: user.email,
          password: user.password,
        });
        if (probe.status === 200) return;
        const s = await kit.rest.login(user.email, next);
        await s.reauth();
        const back = await s.changePasswordTo(next, user.password);
        if (back.status !== 204) throw new Error(`password restore answered ${String(back.status)}`);
      });
      const other = await login(kit, "owner");
      assert.equal((await other.reauth()).status, 200, "reauth");
      const changed = await other.changePassword(next);
      assert.equal(
        changed.status,
        204,
        `password change answered ${String(changed.status)} (${errorCode(changed.body)})`,
      );
      // threat-model.md:216 and api.md me/password: the other sessions are signed out. Replay the old session.
      const replay = await old.me();
      assert.equal(replay.status, 401, "the old session must be refused");
      await restart(browser, kit);
      await sleep(20_000);
      await kit.run.snapshot(browser, "device-after-password-change");
      const signedOut = await browser.$(OT.email).isDisplayed();
      kit.run.log(
        `device after the change: sign-in form shown ${String(signedOut)}, task list shown ${String(await browser.$(OT.openMenu).isDisplayed())}`,
      );
      const after = await scanData(kit, [title]);
      // Documented: the device keeps its local copy after a password change (threat-model.md:216).
      if (positive) assert.equal(sentinelPresent(after, title), true, "the device must keep its local copy");
      else kit.run.log("local-copy retention NOT concluded: the sentinel was not visible in plaintext before");
    });
  });
});

describe("P3-OT-SESS-005 Change server clears what the old server left", () => {
  it("clears the data directory and the schedule through Change server", async () => {
    await withCase(kit, "P3-OT-SESS-005", async (c) => {
      const title = await seed(c, "1");
      await openApp(browser, kit, "owner");
      await waitReady(browser, async () => (await browser.$(OTX.task(title)).isDisplayed()) || undefined, {
        what: "the seeded title on screen",
        timeoutMs: 60_000,
      });
      const positive = await positiveControl(kit, title);
      kit.run.log(`alarms naming the package before: ${String(await alarms(kit))}`);
      // The app's own "Change server" shortcut (res/xml/shortcuts.xml, ACTION_CHANGE_SERVER at MainActivity.kt:909). Nothing on
      // the Settings page offers it (dump 020 of run 47573901608), so the shortcut's intent is sent with adb: a documented
      // shortcut for a user step that needs a launcher long press. adb root lets the shell start the non-exported activity.
      await shell(`am start -n ${kit.app.appPackage}/.ShortcutActivity -a app.opentodo.CHANGE_SERVER`);
      // MainActivity.kt:717-723: it asks first, then forgetServer() runs and SetupActivity opens.
      await tapOn(browser, OTX.alertPositive, { ...kit.common, name: "Change server (confirm)" });
      await waitReady(browser, async () => (await browser.$(OT.address).isDisplayed()) || undefined, {
        what: "the server address screen after Change server",
        timeoutMs: 60_000,
      });
      await waitGone(kit, title, positive);
      assert.equal(await alarms(kit), 0, "dumpsys alarm must show no alarm of the package");
      const widget = (await shell(`dumpsys appwidget | grep -c "${kit.app.appPackage}"; true`)).trim();
      kit.run.log(`widget: appwidget lines naming the package ${widget}; no widget placed, not checked (decision D14)`);
    });
  });
});
