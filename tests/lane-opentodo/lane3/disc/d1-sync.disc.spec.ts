import { randomBytes } from "node:crypto";
import { browser } from "@wdio/globals";
import { closeKit, login, openApp, openKit, sleep, withCase, type Kit } from "../../../../src/mobile/opentodo/kit.js";
import { OTX } from "../../../../src/mobile/opentodo/lane1-screens.js";
import { removeTasksTitled, sentinel } from "../../../../src/mobile/opentodo/sentinel.js";
import { opsOnField, type SyncPull } from "../../../../src/mobile/opentodo/sync-pull.js";
import { buildOp, runnerDeviceId } from "../../../../src/mobile/opentodo/sync-ops.js";
import { waitReady } from "../../../../src/mobile/ready.js";
import { tapOn } from "../../../../src/mobile/typing.js";
import { discDump, discNote, discStop, idOf, postSync, pullAll } from "./support.js";

/**
 * TEMPORARY discovery (remove before the PR is marked ready). OpenTodo lane 3, job p3-ot-l3-disc-a, probe d1 (SYNC-001).
 * Seed T as the owner through REST, open it on the phone, cut the phone's network through the fault proxy (block), edit T in
 * the app with the lane 2 title route (tap the row, set the EditText), edit T as device B (the runner's op, its own device id
 * and stamp), reconnect (pass), then record: the REST read of T, the server's op log through a pull, the app row, the proxy
 * log (status codes per path). The sync status text has no proven selector: it is dumped and STOPPED.
 *
 * Variants: (1) app edits title, runner edits description; (2) app edits title earlier, runner edits title later; (3) runner
 * deletes T through REST while the app edits it. Variant (3) uses the REST DELETE (a server write), not a sync op: a device-B
 * delete op is UNVERIFIED and is not used here.
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

const pathOf = (url: string): string => url.replace(/\?.*$/, "");

/** Lane 2 route (net.spec.ts STATE-002): tap the row, then set the EditText that holds the old title. False when not found. */
async function editTitleInApp(from: string, to: string): Promise<boolean> {
  await tapOn(browser, OTX.task(from), { ...kit.common, name: "open task" });
  let field: WebdriverIO.Element | undefined;
  try {
    field = await waitReady(
      browser,
      async () => {
        for (const el of await browser.$$("android.widget.EditText")) {
          if ((await el.getText()) === from) return el;
        }
        return undefined;
      },
      { what: "title field of the open task (lane 2 route)", timeoutMs: 30_000 },
    );
  } catch {
    discNote(kit, "d1 title field", "not found within 30 s");
    return false;
  }
  await field.setValue(to);
  return true;
}

async function waitRowShown(title: string): Promise<void> {
  await waitReady(browser, async () => (await browser.$(OTX.task(title)).isDisplayed()) || undefined, {
    what: `row ${title} on the phone`,
    timeoutMs: 120_000,
  });
}

describe("DISC d1 SYNC-001: two writers while the phone is offline", () => {
  for (const variant of ["1-different-fields", "2-same-field-later-wins", "3-runner-deletes"] as const) {
    it(`records variant ${variant}`, async () => {
      await withCase(kit, "P3-OT-SYNC-001", async (c) => {
        const title = sentinel(c.prefix, `t${variant.slice(0, 1)}`);
        const appEdit = `${title}-app`;
        const owner = await login(kit, "owner");
        c.cleanup.add("remove the sentinel rows", async () => {
          await removeTasksTitled(owner, title);
          await removeTasksTitled(owner, appEdit);
        });
        const seeded = await owner.createTask({ title });
        const id = idOf(seeded.body);
        discNote(kit, `d1 ${variant} seed status`, String(seeded.status));
        if (id === undefined) {
          discStop(kit, `d1 ${variant}`, "no task id from the REST create");
          return;
        }

        const device = runnerDeviceId(kit.runId, `b-${variant.slice(0, 1)}`, randomBytes(3).toString("hex"));
        const pair = owner.cookiePair;
        await openApp(browser, kit, "owner");
        await waitRowShown(title);
        await discDump(browser, `d1-${variant}-seeded`);

        kit.proxy.setMode("block");
        discNote(kit, `d1 ${variant} proxy`, "block (phone offline)");
        const edited = await editTitleInApp(title, appEdit);
        discNote(kit, `d1 ${variant} app edit done`, String(edited));
        if (!edited) {
          discStop(kit, `d1 ${variant} app edit`, "the lane 2 title route did not find the EditText");
          kit.proxy.setMode("pass");
          return;
        }
        await sleep(2000);

        const wall = Date.now();
        if (variant.startsWith("3")) {
          const del = await owner.deleteTask(id);
          discNote(
            kit,
            `d1 ${variant} runner REST delete`,
            `status ${String(del.status)} (server write, not a sync op)`,
          );
        } else {
          const one = variant.startsWith("1");
          const op = buildOp({
            id: `op-${String(wall)}`,
            entity: "task",
            entityId: id,
            field: one ? "description" : "title",
            value: one ? "runner note" : `${title}-runner`,
            ts: one ? wall : wall + 5000,
            device,
          });
          const r = await postSync(kit, pair, device, 0, [op]);
          discNote(kit, `d1 ${variant} runner sync status`, String(r.status));
          discNote(kit, `d1 ${variant} runner answer (first 300 chars)`, JSON.stringify(r.body).slice(0, 300));
        }

        kit.proxy.setMode("pass");
        discNote(kit, `d1 ${variant} reconnect`, "pass");
        await sleep(20_000);

        const rest = await owner.getTask(id);
        discNote(kit, `d1 ${variant} REST read status`, String(rest.status));
        discNote(kit, `d1 ${variant} REST read title`, String((rest.body as { title?: unknown }).title));
        const pull: SyncPull = await pullAll(kit, pair, device);
        discNote(
          kit,
          `d1 ${variant} pulled title ops`,
          JSON.stringify(opsOnField(pull, id, "title").map((o) => ({ ts: o.ts, device: o.device }))),
        );
        discNote(
          kit,
          `d1 ${variant} pulled description ops`,
          JSON.stringify(opsOnField(pull, id, "description").map((o) => ({ ts: o.ts, device: o.device }))),
        );
        discNote(kit, `d1 ${variant} server clock`, String(pull.serverTime));
        const rows = await browser.$$(OTX.task(appEdit));
        discNote(kit, `d1 ${variant} app row for the app edit present`, String(rows.length > 0));
        discNote(
          kit,
          `d1 ${variant} proxy log`,
          JSON.stringify(kit.proxy.entries.map((e) => ({ m: e.method, p: pathOf(e.path), s: e.status, a: e.action }))),
        );
        await discDump(browser, `d1-${variant}-after`);
        discStop(
          kit,
          `d1 ${variant} sync status text`,
          "no selector for the sync status line is proven in lane code; the page source is dumped",
        );
      });
    });
  }
});
