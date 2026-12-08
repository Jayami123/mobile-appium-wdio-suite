import { createHash } from "node:crypto";
import { browser } from "@wdio/globals";
import { closeKit, login, openApp, openKit, sleep, withCase, type Kit } from "../../../../src/mobile/opentodo/kit.js";
import { OTX } from "../../../../src/mobile/opentodo/lane1-screens.js";
import { OT } from "../../../../src/mobile/opentodo/screens.js";
import { sentinel } from "../../../../src/mobile/opentodo/sentinel.js";
import { tapOn } from "../../../../src/mobile/typing.js";
import { discDump, discNote, discStop } from "./support.js";

/**
 * TEMPORARY discovery (remove before the PR is marked ready). OpenTodo lane 3, job p3-ot-l3-disc-e, probe d7 (SYNC-003).
 * Note N is seeded by REST (POST /api/v1/notes). The phone goes offline (fault proxy block). The app edits the FIRST PARAGRAPH
 * through the note editor (route found in web/src/app/notes/NoteEditor.tsx: the body is a textbox, aria-label "Notes"; the
 * route is taken from same-step dumps and STOPS when the body is not an EditText in the dump). The runner appends a paragraph
 * (POST /api/v1/notes/{id}/append, documented) after reading body_version. Reconnect (pass), then a bounded wait (no taps, up to
 * 90 s, 2 s steps) for the app's edit to appear on the server. Both must be present. Then the runner's PATCH with the STALE
 * body_version read before the append (If-Match): run 47750564095 recorded 409 body_changed, and PUT 405; this probe repeats it.
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

const digest = (s: unknown): string =>
  createHash("sha256")
    .update(s === undefined ? "" : JSON.stringify(s))
    .digest("hex")
    .slice(0, 16);

describe("DISC d7 SYNC-003: note edited on two writers, stale If-Match", () => {
  it("offline app edit of the first paragraph, runner append, reconnect, stale write", async () => {
    await withCase(kit, "P3-OT-SYNC-003", async (c) => {
      const title = sentinel(c.prefix, "note");
      const firstApp = `${title}-app-first`;
      const owner = await login(kit, "owner");
      const auth = { kind: "cookie", pair: owner.cookiePair } as const;
      const created = await kit.rest.request("POST", "/api/v1/notes", auth, {
        title,
        description: `${title}-para-one\n\n${title}-para-two`,
      });
      discNote(kit, "d7 create note status", String(created.status));
      const idRaw = (created.body as { id?: unknown } | undefined)?.id;
      if (typeof idRaw !== "string") {
        discStop(kit, "d7 note", "no note id from POST /api/v1/notes");
        return;
      }
      const noteId: string = idRaw;
      c.cleanup.add("delete and purge the note", async () => {
        await kit.rest.request("DELETE", `/api/v1/notes/${noteId}`, auth, {});
        await kit.rest.request("DELETE", `/api/v1/notes/${noteId}/purge`, auth, {});
      });
      const read0 = await kit.rest.request("GET", `/api/v1/notes/${noteId}`, auth);
      const bv0 = String((read0.body as { body_version?: unknown } | undefined)?.body_version);
      discNote(kit, "d7 body_version read before the offline edit", bv0);

      await openApp(browser, kit, "owner");
      kit.proxy.setMode("block");
      discNote(kit, "d7 proxy", "block (phone offline)");
      // The navigation: the menu button (OT.openMenu, proven), then the Notes entry. Web: the SpaceSwitch option label "Notes"
      // (web/src/app/SpaceSwitch.tsx) and the sidebar nav aria-label "Notes" (Sidebar.tsx). The entry is tapped only when the
      // same-step dump holds an element whose text is exactly "Notes".
      await tapOn(browser, OT.openMenu, { ...kit.common, name: "open menu" });
      await sleep(1500);
      const menuSource = await discDump(browser, "d7-menu");
      if (menuSource.includes('text="Notes"')) {
        await browser.$('android=new UiSelector().text("Notes")').click();
        discNote(kit, "d7 Notes entry", "tapped (exact text from the menu dump)");
      } else {
        discNote(kit, "d7 Notes entry", "no element with exact text Notes in the menu dump");
      }
      await sleep(2000);
      const listSource = await discDump(browser, "d7-notes-list");
      const inList = listSource.includes(title);
      discNote(kit, "d7 note title in the Notes list dump", String(inList));
      if (!inList) {
        discStop(kit, "d7 app side", "the note title is not in the Notes list dump; the editor route is not reached");
        kit.proxy.setMode("pass");
        return;
      }
      await tapOn(browser, OTX.textContains(title), { ...kit.common, name: "open note" });
      await sleep(2000);
      const editorSource = await discDump(browser, "d7-note-editor");
      const editable = /class="android\.widget\.EditText"[^>]*text="[^"]*para-one/.test(editorSource);
      discNote(kit, "d7 first paragraph is an EditText in the editor dump", String(editable));
      if (!editable) {
        discStop(
          kit,
          "d7 app edit",
          "the note body is not an EditText in the editor dump (role textbox, aria-label Notes)",
        );
        kit.proxy.setMode("pass");
        return;
      }
      const field = browser.$(`//android.widget.EditText[contains(@text,"${title}-para-one")]`);
      await field.setValue(firstApp);
      discNote(kit, "d7 app edit typed (first paragraph)", "set");
      await sleep(2000);

      const appended = await kit.rest.request("POST", `/api/v1/notes/${noteId}/append`, auth, {
        text: `${title}-runner-para`,
      });
      discNote(kit, "d7 runner append status", String(appended.status));

      kit.proxy.setMode("pass");
      discNote(kit, "d7 reconnect", "pass");
      const started = Date.now();
      let both = false;
      while (Date.now() - started < 90_000 && !both) {
        await sleep(2000);
        const r = await kit.rest.request("GET", `/api/v1/notes/${noteId}`, auth);
        const text = JSON.stringify(r.body);
        both = text.includes(firstApp) && text.includes(`${title}-runner-para`);
      }
      discNote(kit, "d7 both edits on the server within 90 s", String(both));
      const body1 = (await kit.rest.request("GET", `/api/v1/notes/${noteId}`, auth)).body;
      discNote(kit, "d7 REST body digest after reconnect", digest(body1));

      const stale = await kit.rest.request(
        "PATCH",
        `/api/v1/notes/${noteId}`,
        auth,
        { description: `${title}-stale` },
        { "if-match": `"${bv0}"` },
      );
      discNote(kit, "d7 stale PATCH status", String(stale.status));
      discNote(kit, "d7 stale PATCH answer (first 300 chars)", JSON.stringify(stale.body).slice(0, 300));
      const put = await kit.rest.request(
        "PUT",
        `/api/v1/notes/${noteId}`,
        auth,
        { description: `${title}-put` },
        { "if-match": `"${bv0}"` },
      );
      discNote(kit, "d7 PUT status (openapi lists no PUT)", String(put.status));
      const body2 = (await kit.rest.request("GET", `/api/v1/notes/${noteId}`, auth)).body;
      discNote(kit, "d7 stale writes changed nothing", String(digest(body2) === digest(body1)));
      await discDump(browser, "d7-after");
    });
  });
});
