import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { shell } from "../../../../src/oracles/adb.js";
import { closeKit, login, openApp, openKit, withCase, type Kit } from "../../../../src/mobile/opentodo/kit.js";
import { OTX } from "../../../../src/mobile/opentodo/lane1-screens.js";
import { errorCode } from "../../../../src/mobile/opentodo/rest.js";
import { removeProject, removeTasksTitled, sentinel } from "../../../../src/mobile/opentodo/sentinel.js";
import { waitReady } from "../../../../src/mobile/ready.js";
import { tapOn } from "../../../../src/mobile/typing.js";

/**
 * OpenTodo lane 1, group NOT IN ANY SUITE (PARTIAL): P3-OT-IDOR-002. See docs/evidence/p3-ot-lane1.md; the Today row is not exposed in page-source. memberB is on the device; the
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
const checked = async (selector: string): Promise<boolean> =>
  (await browser.$(selector).getAttribute("checked")) === "true";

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
