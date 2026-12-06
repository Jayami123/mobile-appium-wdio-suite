import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { shell } from "../../../src/oracles/adb.js";
import { expectDefect } from "../../../src/mobile/opentodo/expected-defect.js";
import { forceStop, getSystem, restoreSystem, setRotation } from "../../../src/mobile/opentodo/display.js";
import { closeKit, login, openApp, openKit, sleep, withCase, type Kit } from "../../../src/mobile/opentodo/kit.js";
import { OTX } from "../../../src/mobile/opentodo/lane1-screens.js";
import { OT } from "../../../src/mobile/opentodo/screens.js";
import { removeTasksTitled, sentinel } from "../../../src/mobile/opentodo/sentinel.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { tapOn } from "../../../src/mobile/typing.js";
import {
  PKG,
  activityRecords,
  addTaskInApp,
  appPid,
  countTitle,
  crashCount,
  resumedLine,
  waitCount,
} from "./helpers.js";

/**
 * OpenTodo lane 2, group ot-l2-net: P3-OT-NET-001/002, P3-OT-STATE-001/002, P3-OT-RACE-001/002. The owner is on the device and
 * the app talks to the fault proxy. Evidence: discovery run 47615556303 (offline queue of 3 reached the server 3 s after a
 * kill and restore; a held request reset by the proxy gave one task; two taps gave one task).
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

const cleanTitles = (c: { cleanup: { add: (n: string, f: () => Promise<void>) => void } }, titles: string[]): void => {
  c.cleanup.add("proxy mode", () => {
    kit.proxy.setMode("pass");
    return Promise.resolve();
  });
  c.cleanup.add("tasks by title", async () => {
    const owner = await login(kit, "owner");
    for (const t of titles) await removeTasksTitled(owner, t);
  });
};

describe("P3-OT-NET-001 twenty tasks queued offline reach the server exactly once", () => {
  it("queues 20 tasks while the proxy blocks, kills the app, restores the link and finds 20, no duplicates", async () => {
    await withCase(kit, "P3-OT-NET-001", async (c) => {
      const titles = Array.from({ length: 20 }, (_, i) => sentinel(c.prefix, `n${String(i + 1).padStart(2, "0")}`));
      cleanTitles(c, titles);
      await openApp(browser, kit, "owner");
      kit.proxy.setMode("block");
      for (const t of titles) await addTaskInApp(kit, t);
      const mine = async (): Promise<string[]> => {
        const owner = await login(kit, "owner");
        const body = (await owner.listTasks()).body as { tasks?: { title?: string }[] };
        return (body.tasks ?? []).map((t) => t.title ?? "").filter((t) => titles.includes(t));
      };
      assert.equal((await mine()).length, 0, "the proxy must hold everything back while it blocks");
      await forceStop(PKG);
      kit.proxy.setMode("pass");
      await shell(`am start -n ${PKG}/.MainActivity`);
      await waitReady(browser, async () => ((await mine()).length >= 20 ? true : undefined), {
        what: "20 queued tasks on the server",
        timeoutMs: 180_000,
        intervalMs: 5000,
      });
      await sleep(15_000);
      const final = await mine();
      assert.equal(final.length, 20, "the server must hold exactly 20 of the queued titles");
      assert.equal(new Set(final).size, 20, "no title may appear twice");
    });
  });
});

describe("P3-OT-NET-002 a held sync request that is reset is applied once", () => {
  it("holds the request, resets the socket, restores the link and finds each change once", async () => {
    await withCase(kit, "P3-OT-NET-002", async (c) => {
      const a = sentinel(c.prefix, "a");
      const b = sentinel(c.prefix, "b");
      cleanTitles(c, [a, b]);
      await openApp(browser, kit, "owner");
      kit.proxy.setMode("hold");
      await addTaskInApp(kit, a);
      await addTaskInApp(kit, b);
      await sleep(8000);
      kit.run.log(`held requests: ${String(kit.proxy.heldCount())}`);
      assert.ok(kit.proxy.heldCount() > 0, "no request was held: the case would prove nothing");
      kit.run.log(`reset ${String(kit.proxy.resetHeld())} held request(s)`);
      kit.proxy.setMode("pass");
      await waitCount(kit, a, 1, 120_000);
      await waitCount(kit, b, 1, 120_000);
    });
  });
});

/** Evidence for P3-OT-BUG-2: discovery run 47615556303 and counted runs 47616476964, 47617296948 and 47618080559. */
const BUG2_EVIDENCE =
  "runs 47615556303, 47616476964, 47617296948, 47618080559; docs/findings/P3-OT-BUG-2-opentodo-quick-add-text-lost-on-rotation.md";

describe("P3-OT-STATE-001 unsaved quick-add text survives a rotation", () => {
  it("types into the add dialog, rotates to landscape and reads the same text", async () => {
    await withCase(kit, "P3-OT-STATE-001", async (c) => {
      const typed = sentinel(c.prefix, "rot");
      const proxyFrom = kit.proxy.entries.length;
      const previous = [await getSystem("accelerometer_rotation"), await getSystem("user_rotation")];
      c.cleanup.add("rotation", async () => {
        await restoreSystem("user_rotation", previous[1] ?? "null");
        await restoreSystem("accelerometer_rotation", previous[0] ?? "null");
        await shell("settings put system user_rotation 0");
      });
      c.cleanup.add("tasks by title", async () => {
        await removeTasksTitled(await login(kit, "owner"), typed);
      });
      await openApp(browser, kit, "owner");
      await tapOn(browser, OTX.addTaskOpen, { ...kit.common, name: "add task (bottom bar)" });
      await waitReady(browser, async () => (await browser.$(OTX.dialogInput).isDisplayed()) || undefined, {
        what: "the add dialog's input",
        timeoutMs: 30_000,
      });
      await browser.$(OTX.dialogInput).setValue(typed);
      assert.equal(await browser.$(OTX.dialogInput).getText(), typed, "the text was not typed");
      await setRotation(1);
      await sleep(5000);
      await kit.run.snapshot(browser, "after-rotation");
      // Guards, outside the wrapper: rotation did not close the dialog, crash the app or provoke a server error.
      assert.equal(await browser.$(OTX.dialogInput).isExisting(), true, "the add dialog closed on rotation");
      assert.deepEqual(await crashCount(), { fatal: 0, anr: 0 }, "the app crashed or hung on rotation");
      const serverErrors = kit.proxy.entries
        .slice(proxyFrom)
        .filter((e) => typeof e.status === "number" && e.status >= 500);
      assert.equal(serverErrors.length, 0, "the server answered 5xx during the case");
      const after = await browser.$(OTX.dialogInput).getText();
      kit.run.log(
        `field after rotation: ${after === typed ? "the typed text" : after === "" ? "empty" : "other text"}`,
      );
      // The correct behaviour, inside the wrapper only: the typed text is still in the field.
      await expectDefect(
        "P3-OT-BUG-2",
        BUG2_EVIDENCE,
        () => {
          assert.equal(after, typed, "the quick-add text changed on rotation");
        },
        kit.run.log,
      );
    });
  });
});

describe("P3-OT-STATE-002 an unsaved task edit survives memory trim and process death without a half edit", () => {
  it("edits a title without saving, trims memory, kills the process, relaunches and finds the old or the new value once", async () => {
    await withCase(kit, "P3-OT-STATE-002", async (c) => {
      const oldTitle = sentinel(c.prefix, "old");
      const newTitle = `${oldTitle}-edit`;
      cleanTitles(c, [oldTitle, newTitle]);
      const owner = await login(kit, "owner");
      assert.equal((await owner.createTask({ title: oldTitle })).status, 201, "seeding");
      await openApp(browser, kit, "owner");
      await tapOn(browser, OTX.task(oldTitle), { ...kit.common, name: "open the task" });
      const field = await waitReady(
        browser,
        async () => {
          for (const el of await browser.$$("android.widget.EditText")) {
            if ((await el.getText()) === oldTitle) return el;
          }
          return undefined;
        },
        { what: "the title field of the open task", timeoutMs: 30_000 },
      );
      await kit.run.snapshot(browser, "task-open");
      await field.setValue(newTitle);
      kit.run.log(`unsaved edit typed; field now reads the new value: ${String((await field.getText()) === newTitle)}`);
      kit.run.log(
        `trim: ${(await shell(`am send-trim-memory ${PKG} RUNNING_CRITICAL 2>&1; true`)).trim().slice(0, 80)}`,
      );
      await shell("input keyevent 3");
      await sleep(2000);
      kit.run.log(
        `kill: ${(await shell(`am kill ${PKG} 2>&1; true`)).trim().slice(0, 80)}; pid after ${await appPid()}`,
      );
      await forceStop(PKG);
      await shell(`am start -n ${PKG}/.MainActivity`);
      await sleep(8000);
      await kit.run.snapshot(browser, "after-relaunch");
      const owner2 = await login(kit, "owner");
      const body = (await owner2.listTasks()).body as { tasks?: { title?: string }[] };
      const titles = (body.tasks ?? []).map((t) => t.title ?? "").filter((t) => t.startsWith(oldTitle));
      kit.run.log(
        `server titles starting with the case prefix: ${String(titles.length)}; old ${String(titles.filter((t) => t === oldTitle).length)}, new ${String(titles.filter((t) => t === newTitle).length)}`,
      );
      assert.equal(titles.length, 1, "exactly one task: no duplicate and no lost task");
      assert.ok(
        [oldTitle, newTitle].includes(titles[0] ?? ""),
        "the title must be the old or the new value, never a half edit",
      );
      kit.run.log(`recorded behaviour: server kept the ${titles[0] === newTitle ? "new" : "old"} value`);
    });
  });
});

describe("P3-OT-RACE-001 a double tap on Add task creates one task", () => {
  it("taps the dialog's Add task button twice at once and finds one task", async () => {
    await withCase(kit, "P3-OT-RACE-001", async (c) => {
      const title = sentinel(c.prefix, "dbl");
      cleanTitles(c, [title]);
      await openApp(browser, kit, "owner");
      await tapOn(browser, OTX.addTaskOpen, { ...kit.common, name: "add task (bottom bar)" });
      await waitReady(browser, async () => (await browser.$(OTX.dialogInput).isDisplayed()) || undefined, {
        what: "the add dialog's input",
        timeoutMs: 30_000,
      });
      await browser.$(OTX.dialogInput).setValue(title);
      const button = await browser.$(OTX.dialogSubmit);
      const at = await button.getLocation();
      const size = await button.getSize();
      const x = Math.round(at.x + size.width / 2);
      const y = Math.round(at.y + size.height / 2);
      await shell(`input tap ${String(x)} ${String(y)} & input tap ${String(x)} ${String(y)} & wait; true`);
      await waitReady(browser, async () => ((await countTitle(kit, title)) > 0 ? true : undefined), {
        what: "the new task on the server",
        timeoutMs: 60_000,
        intervalMs: 3000,
      });
      await sleep(15_000);
      assert.equal(await countTitle(kit, title), 1, "the server must hold the task exactly once");
    });
  });
});

describe("P3-OT-RACE-002 Back leaves the app only at the root and keeps working after a resume", () => {
  it("walks Inbox, Today and Upcoming, presses Back at each level and at the root, resumes and presses Back again", async () => {
    await withCase(kit, "P3-OT-RACE-002", async () => {
      // MainActivity.kt:166-176: Back goes back in the page history, and on the first screen moveTaskToBack(true); the
      // callback stays on, so Back works again after a resume (shell-repairs D4). OpenTodo's own audit lists "Android Back
      // exits the app after the first exit and resume" as a defect: this case checks that v1.11.0 does not have it.
      await openApp(browser, kit, "owner");
      await tapOn(browser, OTX.destination("Today"), { ...kit.common, name: "Today" });
      await tapOn(browser, OTX.destination("Upcoming"), { ...kit.common, name: "Upcoming" });
      const pid = await appPid();
      assert.notEqual(pid, "", "no app process");
      const trail: string[] = [];
      let backs = 0;
      let leftApp = false;
      for (let i = 0; i < 6 && !leftApp; i += 1) {
        await shell("input keyevent 4");
        backs += 1;
        await sleep(2500);
        const top = await resumedLine();
        const records = await activityRecords();
        trail.push(
          `back ${String(backs)}: ${top.includes(`${PKG}/`) ? "app resumed" : "app not resumed"}; activity records ${String(records)}`,
        );
        leftApp = !top.includes(`${PKG}/`);
        assert.ok(records > 0, `Back finished the activity (back ${String(backs)})`);
      }
      for (const line of trail) kit.run.log(`  ${line}`);
      assert.equal(leftApp, true, "Back never reached the root: a loop");
      assert.ok(backs <= 4, `too many Back presses before leaving: ${String(backs)}`);
      assert.equal(await appPid(), pid, "the process changed: the app was killed, not backgrounded");
      // Resume and press Back again: the second exit must also only background the app.
      const resumed = (await shell(`am start -n ${PKG}/.MainActivity 2>&1; true`)).replace(/\s+/g, " ");
      kit.run.log(`resume: ${resumed.slice(0, 120)}`);
      await sleep(3000);
      assert.equal(await appPid(), pid, "the process changed on resume");
      assert.equal(await browser.$(OT.openMenu).isDisplayed(), true, "the app did not come back with its task list");
      await shell("input keyevent 4");
      await sleep(2500);
      const top = await resumedLine();
      kit.run.log(
        `second exit: ${top.includes(`${PKG}/`) ? "app resumed" : "app not resumed"}; records ${String(await activityRecords())}`,
      );
      assert.equal(top.includes(`${PKG}/`), false, "the second Back did not leave the app");
      assert.ok((await activityRecords()) > 0, "the second Back finished the activity (the audit's defect)");
      assert.equal(await appPid(), pid, "the second Back killed the process");
    });
  });
});
