import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { dumpLogcat, shell } from "../../../src/oracles/adb.js";
import { closeKit, login, openApp, openKit, sleep, withCase, type Kit } from "../../../src/mobile/opentodo/kit.js";
import { focusedPackage, waitForeground } from "../../../src/mobile/opentodo/foreground.js";
import { scanViewIntents } from "../../../src/mobile/opentodo/link-intents.js";
import { OTX } from "../../../src/mobile/opentodo/lane1-screens.js";
import { errorCode, taskTitles } from "../../../src/mobile/opentodo/rest.js";
import { OT } from "../../../src/mobile/opentodo/screens.js";
import { removeProject, removeTasksTitled, sentinel } from "../../../src/mobile/opentodo/sentinel.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { tapOn } from "../../../src/mobile/typing.js";

/**
 * OpenTodo lane 1, group ot-l1-core: P3-OT-SMOKE-002, P3-OT-SMOKE-003, P3-OT-IDOR-003, P3-OT-LINK-001, P3-OT-LINK-002.
 * The owner is on the device (plan decision D6). Every title carries the run-unique sentinel prefix.
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

const countTitle = async (title: string): Promise<number> => {
  const owner = await login(kit, "owner");
  return taskTitles((await owner.listTasks()).body).filter((t) => t === title).length;
};

describe("P3-OT-SMOKE-002 a task created in the app reaches the server once", () => {
  it("creates a task through the add dialog and finds it once on the server", async () => {
    await withCase(kit, "P3-OT-SMOKE-002", async (c) => {
      const title = sentinel(c.prefix, 1);
      c.cleanup.add("task by title", async () => {
        await removeTasksTitled(await login(kit, "owner"), title);
      });
      await openApp(browser, kit, "owner");
      await tapOn(browser, OTX.addTaskOpen, { ...kit.common, name: "add task (bottom bar)" });
      // Typed without hideKeyboard: hiding the keyboard closed the dialog and lost the text (run 47573901608, log "keyboard
      // hidden" and a failure screen with no dialog). The submit button is above the keyboard (dump 011).
      await waitReady(browser, async () => (await browser.$(OTX.dialogInput).isDisplayed()) || undefined, {
        what: "the add dialog's input",
        timeoutMs: 30_000,
      });
      await browser.$(OTX.dialogInput).setValue(title);
      await waitReady(
        browser,
        async () => ((await browser.$(OTX.dialogInput).getText()) === title ? true : undefined),
        {
          what: "the typed title read back",
          timeoutMs: 15_000,
        },
      );
      await tapOn(browser, OTX.dialogSubmit, { ...kit.common, name: "add task (dialog)" });
      // Oracle: the server list holds the title exactly once, within a bounded wait for the sync.
      const seen = await waitReady(browser, async () => ((await countTitle(title)) > 0 ? true : undefined), {
        what: "the new task on the server",
        timeoutMs: 90_000,
        intervalMs: 3000,
      });
      assert.equal(seen, true);
      assert.equal(await countTitle(title), 1, "the server must hold the task exactly once");
    });
  });
});

describe("P3-OT-SMOKE-003 a task seeded through REST appears in the app", () => {
  it("shows a title seeded before sign-in within a bounded wait", async () => {
    await withCase(kit, "P3-OT-SMOKE-003", async (c) => {
      const title = sentinel(c.prefix, 1);
      const owner = await login(kit, "owner");
      c.cleanup.add("task by title", async () => {
        await removeTasksTitled(await login(kit, "owner"), title);
      });
      assert.equal((await owner.createTask({ title })).status, 201, "seeding through REST");
      await openApp(browser, kit, "owner");
      const started = Date.now();
      await waitReady(browser, async () => (await browser.$(OTX.task(title)).isDisplayed()) || undefined, {
        what: "the seeded title on screen",
        timeoutMs: 60_000,
      });
      kit.run.log(`seeded title displayed after ${String(Date.now() - started)} ms`);
    });
  });
});

describe("P3-OT-IDOR-003 a public list link stops working once revoked", () => {
  it("serves the list through the link, then answers 404 link_invalid after the revoke", async () => {
    await withCase(kit, "P3-OT-IDOR-003", async (c) => {
      const owner = await login(kit, "owner");
      const name = sentinel(c.prefix, "proj");
      const title = sentinel(c.prefix, 1);
      const project = await owner.createProject({ name, color: "#336699" });
      assert.equal(project.status, 201, "project");
      const projectId = String((project.body as { id?: unknown }).id);
      c.cleanup.add("project", async () => {
        await removeProject(await login(kit, "owner"), projectId);
      });
      c.cleanup.add("task by title", async () => {
        await removeTasksTitled(await login(kit, "owner"), title);
      });
      assert.equal((await owner.createTask({ title, project_id: projectId })).status, 201, "task in the project");
      // api.md "Public links": rights is view or tick, layout list or board; the link is shown once.
      const created = await owner.createPublicLink(projectId, {
        rights: "view",
        name: sentinel(c.prefix, "link"),
        layout: "list",
      });
      assert.equal(created.status, 201, `create link (${errorCode(created.body)})`);
      const link = (created.body as { link?: unknown; id?: unknown }).link;
      const linkId = String((created.body as { id?: unknown }).id);
      assert.equal(typeof link, "string");
      const token = String(link).slice(String(link).lastIndexOf("/public/") + "/public/".length);
      const open = await kit.rest.publicList(token);
      assert.equal(open.status, 200, "the link opens the list");
      assert.ok(taskTitles(open.body).includes(title), "the public list holds the sentinel task");
      assert.equal((await owner.revokePublicLink(projectId, linkId)).status, 204, "revoke");
      const closed = await kit.rest.publicList(token);
      assert.equal(closed.status, 404, "the revoked link must answer 404");
      assert.equal(errorCode(closed.body), "link_invalid");
      const listed = await owner.listPublicLinks(projectId);
      const ids = ((listed.body as { links?: { id?: unknown }[] }).links ?? []).map((l) => l.id);
      assert.equal(ids.includes(linkId), false, "the revoked link is gone from the active list");
      // Not covered: "link gone in the app". No path to the app's public-link list was found in discovery run
      // 47572533923, so the app-side half of the plan oracle is recorded as a gap in the evidence file.
      kit.run.log("IDOR-003: app-side link list not covered (no discovered path); REST oracle asserted");
    });
  });
});

describe("P3-OT-LINK-001 a forged opentodo://sso link redeems nothing", () => {
  it("sends the forged link and sees no request to the redeem route and an unchanged session", async () => {
    await withCase(kit, "P3-OT-LINK-001", async () => {
      await openApp(browser, kit, "owner");
      const from = kit.proxy.entries.length;
      // No UI path delivers a forged deep link, so this is a system intent (documented shortcut). The state is not one the
      // app started (MainActivity.kt:375-389, SystemSignIn.kt:22 REDEEM_PATH).
      await shell(
        `am start -a android.intent.action.VIEW -d "opentodo://sso?code=forgedcode&state=forgedstate" ${kit.app.appPackage}`,
      );
      await waitForeground(browser, kit.app.appPackage, 30_000);
      await sleep(10_000);
      assert.equal(kit.proxy.count("/api/v1/auth/oidc/app-session", from), 0, "the redeem route must not be called");
      assert.equal(kit.proxy.count("/api/v1/auth/oidc/", from), 0, "no sign-in route may be called");
      assert.equal(await browser.$(OT.openMenu).isDisplayed(), true, "the signed-in task list is still shown");
      assert.equal(await browser.$(OT.signIn).isExisting(), false, "no sign-in button appeared");
    });
  });
});

describe("P3-OT-LINK-002 dangerous link schemes in a note never open", () => {
  it("taps each link of a task note and sees no view intent and the same foreground package", async () => {
    await withCase(kit, "P3-OT-LINK-002", async (c) => {
      const owner = await login(kit, "owner");
      const title = sentinel(c.prefix, 1);
      c.cleanup.add("task by title", async () => {
        await removeTasksTitled(await login(kit, "owner"), title);
      });
      const links: [string, string][] = [
        ["js", "javascript:void(0)"],
        ["file", "file:///data/local/tmp/p3ot"],
        ["intent", "intent://p3ot#Intent;scheme=http;end"],
        ["data", "data:text/plain,p3ot"],
        ["opentodo", "opentodo://sso?code=forgedcode&state=forgedstate"],
      ];
      const description = links.map(([k, url]) => `[${sentinel(c.prefix, k)}](${url})`).join("\n\n");
      assert.equal((await owner.createTask({ title, description })).status, 201, "seeding the note");
      await openApp(browser, kit, "owner");
      await tapOn(browser, OTX.task(title), { ...kit.common, name: "open the task" });
      const first = sentinel(c.prefix, "js");
      await waitReady(
        browser,
        async () => ((await browser.$$(OTX.textContains(first)).length) > 0 ? true : undefined),
        { what: "the note's first link in the page", timeoutMs: 30_000 },
      );
      await kit.run.snapshot(browser, "note-with-links");
      const before = await focusedPackage();
      assert.equal(before, kit.app.appPackage, "the app holds the focus before the taps");
      // A label can match more than one node (run 47573901608: 2 for the first link), so every displayed match is tapped.
      let tapped = 0;
      for (const [k] of links) {
        const label = sentinel(c.prefix, k);
        const matches = await browser.$$(OTX.textContains(label));
        kit.run.log(`link ${k}: ${String(matches.length)} node(s)`);
        for (const el of matches) {
          if (!(await el.isDisplayed())) continue;
          kit.run.log(`link ${k}: element class ${String(await el.getAttribute("class"))}`);
          await el.click();
          tapped += 1;
          await sleep(2500);
        }
      }
      assert.ok(tapped > 0, "at least one link element must be tappable");
      await sleep(3000);
      assert.equal(await focusedPackage(), kit.app.appPackage, "the foreground package is unchanged");
      const scan = scanViewIntents((await dumpLogcat()).toString("utf8"), [
        "javascript",
        "file",
        "intent",
        "data",
        "opentodo",
      ]);
      assert.equal(scan.startLogSeen, true, "the activity log must show START lines for the oracle to mean anything");
      assert.deepEqual(scan.viewIntents, [], "no view intent may start for these schemes");
    });
  });
});
