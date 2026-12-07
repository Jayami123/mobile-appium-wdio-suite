import { createHash } from "node:crypto";
import { browser } from "@wdio/globals";
import { closeKit, login, openApp, openKit, withCase, type Kit } from "../../../../src/mobile/opentodo/kit.js";
import { sentinel } from "../../../../src/mobile/opentodo/sentinel.js";
import { discDump, discNote, discStop } from "./support.js";

/**
 * TEMPORARY discovery (remove before the PR is marked ready). OpenTodo lane 3, job p3-ot-l3-disc-e, probe d7 (SYNC-003).
 * Note N is seeded by REST as the owner (POST /api/v1/notes, documented in docs/api.md "Replacing the text"). The runner
 * appends a paragraph (POST /api/v1/notes/{id}/append, documented, no If-Match). Then the runner sends a PATCH with the STALE
 * body_version it read before the append, with If-Match set to it. Then a PUT with the same If-Match, because docs/openapi.json
 * lists no PUT on /api/v1/notes/{id} (recorded as what the server answers, not assumed). Each answer is recorded with its status,
 * error code and body_version, and the stored text is read again to show whether the stale write changed anything.
 *
 * The app side is STOPPED: no proven selector for editing a note's first paragraph exists in lane code (the lane 1 and lane 2
 * specs only read notes, LINK-002). The page source of the list after sign-in is dumped so the next round can look for the note.
 * Nothing here is a verdict. Note ids are kept for the cleanup (DELETE, then purge).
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

describe("DISC d7 SYNC-003: note appended by the runner, stale If-Match", () => {
  it("records the append and every stale write, then the app side", async () => {
    await withCase(kit, "P3-OT-SYNC-003", async (c) => {
      const title = sentinel(c.prefix, "note");
      const owner = await login(kit, "owner");
      const auth = { kind: "cookie", pair: owner.cookiePair } as const;
      const created = await kit.rest.request("POST", "/api/v1/notes", auth, {
        title,
        description: `${title}-para-one`,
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
      discNote(kit, "d7 read before append: body_version", bv0);

      const appended = await kit.rest.request("POST", `/api/v1/notes/${noteId}/append`, auth, {
        text: `${title}-runner-para`,
      });
      discNote(kit, "d7 runner append status", String(appended.status));
      discNote(kit, "d7 runner append answer (first 300 chars)", JSON.stringify(appended.body).slice(0, 300));

      const read1 = await kit.rest.request("GET", `/api/v1/notes/${noteId}`, auth);
      const body1 = read1.body;
      const bv1 = String((body1 as { body_version?: unknown } | undefined)?.body_version);
      discNote(kit, "d7 read after append: body_version changed", String(bv1 !== bv0));
      discNote(kit, "d7 read after append: REST body digest", digest(body1));
      discNote(
        kit,
        "d7 read after append: description and appends (text)",
        JSON.stringify({
          description: (body1 as { description?: unknown } | undefined)?.description,
          appends: (body1 as { appends?: unknown } | undefined)?.appends,
        }).slice(0, 500),
      );

      const stale = await kit.rest.request(
        "PATCH",
        `/api/v1/notes/${noteId}`,
        auth,
        { description: `${title}-stale-write` },
        { "if-match": `"${bv0}"` },
      );
      discNote(kit, "d7 stale PATCH status", String(stale.status));
      discNote(kit, "d7 stale PATCH answer (first 300 chars)", JSON.stringify(stale.body).slice(0, 300));

      const put = await kit.rest.request(
        "PUT",
        `/api/v1/notes/${noteId}`,
        auth,
        { description: `${title}-stale-put` },
        { "if-match": `"${bv0}"` },
      );
      discNote(kit, "d7 stale PUT status (openapi lists no PUT on this route)", String(put.status));
      discNote(kit, "d7 stale PUT answer (first 300 chars)", JSON.stringify(put.body).slice(0, 300));

      const read2 = await kit.rest.request("GET", `/api/v1/notes/${noteId}`, auth);
      const body2 = read2.body;
      discNote(
        kit,
        "d7 stale writes changed nothing (digest equal to the read after append)",
        String(digest(body2) === digest(body1)),
      );
      discNote(
        kit,
        "d7 read after the stale writes: body_version",
        String((body2 as { body_version?: unknown } | undefined)?.body_version),
      );

      await openApp(browser, kit, "owner");
      const source = await discDump(browser, "d7-app-list");
      discNote(kit, "d7 app list shows the note title", String(source.includes(title)));
      discStop(
        kit,
        "d7 app edit of the first paragraph (offline)",
        "no proven note-edit selector in lane code; the offline edit and reconnect are not run",
      );
    });
  });
});
