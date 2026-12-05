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
  signInShown,
  sleep,
  withCase,
  type Kit,
} from "../../../src/mobile/opentodo/kit.js";
import { OTX } from "../../../src/mobile/opentodo/lane1-screens.js";
import { errorCode, taskTitles } from "../../../src/mobile/opentodo/rest.js";
import { removeProject, removeTasksTitled, sentinel } from "../../../src/mobile/opentodo/sentinel.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { tapOn } from "../../../src/mobile/typing.js";
import { waitGone } from "./helpers.js";

/**
 * OpenTodo lane 1, group ot-l1-member: P3-OT-SESS-002, P3-OT-IDOR-001 and P3-OT-IDOR-002. memberB is on the device; the
 * owner and memberA act through REST (plan decision D6). The offline edit is the row's completion toggle (009 dump).
 * Documented rules: threat-model.md:217 (unsynced changes on a revoked device are lost); api.md (a viewer cannot write).
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

const shown = async (selector: string): Promise<boolean> => browser.$(selector).isDisplayed();
const waitShown = (selector: string, what: string, timeoutMs = 60_000): Promise<true> =>
  waitReady(browser, async () => ((await shown(selector)) ? (true as const) : undefined), { what, timeoutMs });
const checked = async (selector: string): Promise<boolean> =>
  (await browser.$(selector).getAttribute("checked")) === "true";

describe("P3-OT-SESS-002 a deactivated member loses the local copy and the queued edit", () => {
  it("wipes the device, keeps the server task unchanged and shows the sign-in", async () => {
    await withCase(kit, "P3-OT-SESS-002", async (c) => {
      const b = kit.seed.users.memberB;
      const title = sentinel(c.prefix, 1);
      const memberB = await login(kit, "memberB");
      c.cleanup.add("task by title", async () => {
        await removeTasksTitled(await login(kit, "memberB"), title);
      });
      c.cleanup.add("reactivate memberB", async () => {
        const owner = await login(kit, "owner");
        await owner.reauth();
        await owner.reactivateUser(b.userId);
      });
      c.cleanup.add("proxy mode", () => {
        kit.proxy.setMode("pass");
        return Promise.resolve();
      });
      assert.equal((await memberB.createTask({ title })).status, 201, "seeding memberB's task");
      await openApp(browser, kit, "memberB");
      await waitShown(OTX.task(title), "the seeded title on screen");
      const present = sentinelPresent(await scanData(kit, [title]), title);
      kit.run.log(`sentinel in plaintext before: ${String(present)}`);
      // The queued edit: the proxy refuses the sync, the member completes the task in the app.
      kit.proxy.setMode("block");
      await tapOn(browser, OTX.taskToggle(title), { ...kit.common, name: "complete the task offline" });
      // A completed row leaves the list (run 47573901608: the first-run sheet came up on the emptied Inbox), so the local
      // edit shows as the row being gone.
      await waitReady(browser, async () => ((await shown(OTX.task(title))) ? undefined : true), {
        what: "the offline edit applied in the app (the row leaves the list)",
        timeoutMs: 15_000,
      });
      const owner = await login(kit, "owner");
      assert.equal((await owner.reauth()).status, 200, "owner reauth");
      const off = await owner.deactivateUser(b.userId);
      assert.equal(off.status, 200, `deactivate answered ${String(off.status)} (${errorCode(off.body)})`);
      kit.proxy.setMode("pass");
      await signInShown(browser, 150_000, "the deactivated member's next contact");
      await waitGone(kit, title, present);
      // The queued edit is lost (threat-model.md:217): after reactivation the server task is still open.
      assert.equal((await owner.reactivateUser(b.userId)).status, 200, "reactivate");
      const list = await (await login(kit, "memberB")).listTasks();
      const row = ((list.body as { tasks?: { title?: string; completed_at?: unknown }[] }).tasks ?? []).find(
        (t) => t.title === title,
      );
      assert.ok(row, "the task still exists on the server");
      assert.equal(row.completed_at ?? null, null, "the server task is unchanged (not completed)");
    });
  });
});

describe("P3-OT-IDOR-001 another user's private project never reaches this device", () => {
  it("keeps memberA's sentinel out of memberB's UI, data directory and REST view", async () => {
    await withCase(kit, "P3-OT-IDOR-001", async (c) => {
      const memberA = await login(kit, "memberA");
      const memberB = await login(kit, "memberB");
      const aTitle = sentinel(c.prefix, "a1");
      const bTitle = sentinel(c.prefix, "b1");
      const project = await memberA.createProject({ name: sentinel(c.prefix, "a-proj"), color: "#336699" });
      assert.equal(project.status, 201, "memberA's private project");
      const projectId = String((project.body as { id?: unknown }).id);
      c.cleanup.add("memberA project", async () => {
        await removeProject(await login(kit, "memberA"), projectId);
      });
      c.cleanup.add("memberA task", async () => {
        await removeTasksTitled(await login(kit, "memberA"), aTitle);
      });
      c.cleanup.add("memberB task", async () => {
        await removeTasksTitled(await login(kit, "memberB"), bTitle);
      });
      const aTask = await memberA.createTask({ title: aTitle, project_id: projectId });
      assert.equal(aTask.status, 201, "memberA's sentinel task");
      const aId = String((aTask.body as { id?: unknown }).id);
      assert.equal((await memberB.createTask({ title: bTitle })).status, 201, "memberB's own task");
      await openApp(browser, kit, "memberB");
      await waitShown(OTX.task(bTitle), "memberB's own task on screen (the sync has run)");
      await sleep(10_000);
      assert.equal(
        await browser.$(OTX.task(aTitle)).isExisting(),
        false,
        "memberA's title must not be on memberB's screen",
      );
      const scan = await scanData(kit, [aTitle, bTitle]);
      const positive = sentinelPresent(scan, bTitle);
      kit.run.log(`memberB's own sentinel in plaintext: ${String(positive)}`);
      if (positive)
        assert.equal(
          scan.hits.some((h) => h.sentinel === aTitle),
          false,
          "memberA's sentinel must not be in the data directory",
        );
      else kit.run.log("data-directory absence NOT concluded: memberB's own sentinel was not visible in plaintext");
      // Server side as memberB: another user's ids answer 403 or 404 (api.md: not found for a task you cannot see).
      const read = await memberB.getTask(aId);
      assert.ok([403, 404].includes(read.status), `memberB reading memberA's task answered ${String(read.status)}`);
      const write = await memberB.updateTask(aId, { title: sentinel(c.prefix, "x") });
      assert.ok([403, 404].includes(write.status), `memberB writing memberA's task answered ${String(write.status)}`);
      assert.equal(
        taskTitles((await memberB.listTasks()).body).includes(aTitle),
        false,
        "memberB's list excludes memberA's task",
      );
      assert.equal(taskTitles((await memberA.listTasks()).body).includes(aTitle), true, "memberA still holds the task");
    });
  });
});

describe("P3-OT-IDOR-002 a demoted editor's offline edit is undone", () => {
  it("keeps the server value and undoes the edit on the device", async () => {
    await withCase(kit, "P3-OT-IDOR-002", async (c) => {
      const b = kit.seed.users.memberB;
      const owner = await login(kit, "owner");
      const title = sentinel(c.prefix, 1);
      const project = await owner.createProject({ name: sentinel(c.prefix, "proj"), color: "#336699" });
      assert.equal(project.status, 201, "owner's project");
      const projectId = String((project.body as { id?: unknown }).id);
      c.cleanup.add("project", async () => {
        await removeProject(await login(kit, "owner"), projectId);
      });
      c.cleanup.add("task by title", async () => {
        await removeTasksTitled(await login(kit, "owner"), title);
      });
      c.cleanup.add("proxy mode", () => {
        kit.proxy.setMode("pass");
        return Promise.resolve();
      });
      const invited = await owner.addMember(projectId, b.email, "editor");
      assert.ok(
        [201, 202].includes(invited.status),
        `add member answered ${String(invited.status)} (${errorCode(invited.body)})`,
      );
      const memberB = await login(kit, "memberB");
      if (invited.status === 202) {
        const open = (await memberB.memberInvitations()).body as { invitations?: { id?: string; targetId?: string }[] };
        const invitation = (open.invitations ?? []).find((i) => i.targetId === projectId);
        assert.ok(invitation?.id, "memberB sees the invitation to the project");
        const accepted = await memberB.acceptInvitation(invitation.id);
        assert.equal(accepted.status, 200, `accept answered ${String(accepted.status)} (${errorCode(accepted.body)})`);
      }
      // The Today view lists tasks due today by the device's own date (run 47573901608: an overdue task was not listed).
      const date = (await shell("date +%Y-%m-%d")).trim();
      assert.match(date, /^\d{4}-\d{2}-\d{2}$/, "the device date");
      const made = await owner.createTask({ title, project_id: projectId, due: { date } });
      assert.equal(made.status, 201, `owner's task (${errorCode(made.body)})`);
      await openApp(browser, kit, "memberB");
      await tapOn(browser, OTX.destination("Today"), { ...kit.common, name: "Today" });
      // Run 47574727281: the screenshot showed the row while page-source said "Nothing due today", so the accessibility tree
      // lagged the page. Re-selecting Inbox then Today re-renders the view; it runs only while the row is not exposed.
      let polls = 0;
      await waitReady(
        browser,
        async () => {
          if (await shown(OTX.task(title))) return true as const;
          polls += 1;
          if (polls % 3 === 0) {
            kit.run.log(`Today view: row not exposed after ${String(polls)} polls, re-selecting Inbox then Today`);
            await tapOn(browser, OTX.destination("Inbox"), { ...kit.common, name: "Inbox" });
            await tapOn(browser, OTX.destination("Today"), { ...kit.common, name: "Today" });
          }
          return undefined;
        },
        { what: "the shared task in the Today view", timeoutMs: 90_000, intervalMs: 3000 },
      );
      kit.proxy.setMode("block");
      await tapOn(browser, OTX.taskToggle(title), { ...kit.common, name: "complete the task offline" });
      await waitReady(browser, async () => ((await shown(OTX.task(title))) ? undefined : true), {
        what: "the offline edit applied (the row leaves the list)",
        timeoutMs: 15_000,
      });
      await owner.reauth();
      const demoted = await owner.setMemberRole(projectId, b.userId, "viewer");
      assert.equal(demoted.status, 200, `demote answered ${String(demoted.status)} (${errorCode(demoted.body)})`);
      kit.proxy.setMode("pass");
      // The server refuses the edit; the device undoes it (plan v2 case text). How the app reports it is recorded.
      await waitReady(
        browser,
        async () => ((await shown(OTX.task(title))) && !(await checked(OTX.taskToggle(title))) ? true : undefined),
        {
          what: "the offline edit undone on the device",
          timeoutMs: 120_000,
          intervalMs: 3000,
        },
      );
      await kit.run.snapshot(browser, "edit-undone-and-reported");
      const list = (await (await login(kit, "owner")).listTasks()).body as {
        tasks?: { title?: string; completed_at?: unknown }[];
      };
      const row = (list.tasks ?? []).find((t) => t.title === title);
      assert.ok(row, "the task exists on the server");
      assert.equal(row.completed_at ?? null, null, "the server value is unchanged");
    });
  });
});
