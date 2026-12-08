import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { closeKit, login, openApp, openKit, sleep, withCase, type Kit } from "../../../src/mobile/opentodo/kit.js";
import { OT } from "../../../src/mobile/opentodo/screens.js";
import { OTX } from "../../../src/mobile/opentodo/lane1-screens.js";
import { sentinel } from "../../../src/mobile/opentodo/sentinel.js";
import { tapOn } from "../../../src/mobile/typing.js";
import { digestOf } from "../../../src/mobile/opentodo/note-digest.js";

/**
 * P3-OT-SYNC-003 (case list section 6): a note edited on two devices, and the If-Match refusal.
 * Note N is seeded by REST (POST /api/v1/notes, docs/api.md). The phone goes offline (fault proxy). The app edits the FIRST
 * PARAGRAPH in the note editor (Open menu, then the Notes entry by its exact text, the note by its title, then the body).
 * The runner appends a paragraph (POST /api/v1/notes/{id}/append) after reading body_version. The phone reconnects and the
 * server must hold BOTH edits. Then the runner sends a PATCH with the body_version it read BEFORE the append as If-Match.
 * Oracle (corrected from the case list's 412; run 48071654796 answered 409 body_changed): the stale write is refused with 409
 * body_changed and changes nothing (the stored note's digest is the same before and after it). PUT is recorded (openapi.json
 * has no PUT on this route; the server answered 405 in run 48071654796).
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

describe("P3-OT-SYNC-003 note edited on two devices, and the stale If-Match", () => {
  it("both edits survive the reconnect; the stale If-Match write is refused with 409 and changes nothing", async () => {
    await withCase(kit, "P3-OT-SYNC-003", async (c) => {
      const title = sentinel(c.prefix, "note");
      const firstApp = `${title}-app-first`;
      const runnerPara = `${title}-runner-para`;
      const owner = await login(kit, "owner");
      const auth = { kind: "cookie", pair: owner.cookiePair } as const;
      const created = await kit.rest.request("POST", "/api/v1/notes", auth, {
        title,
        description: `${title}-para-one\n\n${title}-para-two`,
      });
      assert.equal(created.status, 201, `creating the note answered ${String(created.status)}`);
      const noteId = (created.body as { id?: unknown }).id;
      assert.equal(typeof noteId, "string", "the note id");
      const id = noteId as string;
      c.cleanup.add("delete and purge the note", async () => {
        const again = await login(kit, "owner");
        const a2 = { kind: "cookie", pair: again.cookiePair } as const;
        await kit.rest.request("DELETE", `/api/v1/notes/${id}`, a2, {});
        await kit.rest.request("DELETE", `/api/v1/notes/${id}/purge`, a2, {});
      });

      const read0 = await kit.rest.request("GET", `/api/v1/notes/${id}`, auth);
      const staleVersion = String((read0.body as { body_version?: unknown }).body_version);

      await openApp(browser, kit, "owner");
      kit.proxy.setMode("block");
      await tapOn(browser, OT.openMenu, { ...kit.common, name: "open menu" });
      await sleep(1500);
      const menu = await browser.getPageSource();
      assert.ok(menu.includes('text="Notes"'), "the menu shows no Notes entry (exact text)");
      await browser.$('android=new UiSelector().text("Notes")').click();
      await sleep(2000);
      await browser.$(OTX.textContains(title)).click();
      await sleep(2000);
      const editor = await browser.getPageSource();
      assert.ok(
        /class="android\.widget\.EditText"[^>]*text="[^"]*para-one/.test(editor),
        "the first paragraph is not an EditText in the editor",
      );
      await browser.$(`//android.widget.EditText[contains(@text,"${title}-para-one")]`).setValue(firstApp);
      await sleep(2000);

      const appended = await kit.rest.request("POST", `/api/v1/notes/${id}/append`, auth, { text: runnerPara });
      assert.equal(appended.status, 201, `the runner's append answered ${String(appended.status)}`);

      kit.proxy.setMode("pass");
      const started = Date.now();
      let both = false;
      while (Date.now() - started < 90_000 && !both) {
        await sleep(2000);
        const text = JSON.stringify((await kit.rest.request("GET", `/api/v1/notes/${id}`, auth)).body);
        both = text.includes(firstApp) && text.includes(runnerPara);
      }
      assert.ok(both, "the server does not hold both edits within 90 s");

      const before = digestOf((await kit.rest.request("GET", `/api/v1/notes/${id}`, auth)).body);
      const stale = await kit.rest.request(
        "PATCH",
        `/api/v1/notes/${id}`,
        auth,
        { description: `${title}-stale` },
        { "if-match": `"${staleVersion}"` },
      );
      assert.equal(stale.status, 409, `the stale If-Match write answered ${String(stale.status)}`);
      assert.equal((stale.body as { error?: { code?: unknown } }).error?.code, "body_changed");
      const after = digestOf((await kit.rest.request("GET", `/api/v1/notes/${id}`, auth)).body);
      assert.equal(after, before, "the stale write changed the stored note");
      kit.run.log(
        `PUT on the route answered ${String((await kit.rest.request("PUT", `/api/v1/notes/${id}`, auth, { description: "x" }, { "if-match": `"${staleVersion}"` })).status)}`,
      );
    });
  });
});
