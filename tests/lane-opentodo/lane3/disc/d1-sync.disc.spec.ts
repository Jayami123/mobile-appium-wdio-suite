import { randomBytes } from "node:crypto";
import { browser } from "@wdio/globals";
import { shell, typeByKeys } from "../../../../src/oracles/adb.js";
import { closeKit, login, openApp, openKit, sleep, withCase, type Kit } from "../../../../src/mobile/opentodo/kit.js";
import { OTX } from "../../../../src/mobile/opentodo/lane1-screens.js";
import { OT } from "../../../../src/mobile/opentodo/screens.js";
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
  // Run 48071654796: setValue did not change the app's state (the task header kept the old title; no app op was made in
  // three variants). This variant types the new title by key codes instead: move to the end, delete the old text, type.
  await field.click();
  await sleep(500);
  await shell("input keyevent 123"); // MOVE_END
  await shell(
    `input keyevent ${Array(from.length + 5)
      .fill("67")
      .join(" ")}`,
  ); // DEL, old text plus a margin
  await typeByKeys(to);
  await sleep(500);
  // Enter (66) blurs the title field, which commits the edit (web/src/app/TitleField.tsx: Enter -> blur -> commit).
  await shell("input keyevent 66");
  await sleep(2000);
  // The app's state is read from the task header ("Complete task <title>"), not from the field.
  const header = (await browser.getPageSource()).includes(`Complete task ${to}`);
  discNote(kit, "d1 title edit: task header shows the new title after Enter", String(header));
  return true;
}

async function waitRowShown(title: string): Promise<void> {
  await waitReady(browser, async () => (await browser.$(OTX.task(title)).isDisplayed()) || undefined, {
    what: `row ${title} on the phone`,
    timeoutMs: 120_000,
  });
}

describe("DISC d1 SYNC-001: two writers while the phone is offline", () => {
  for (const variant of [
    "1-different-fields",
    "2-same-field-later-wins",
    "3-runner-deletes",
    "3b-runner-tombstone-op",
  ] as const) {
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
        if (variant === "3b-runner-tombstone-op") {
          // Device-B delete as a sync op: docs/sync.md lists task.deleted_at (number or null) as a field; a tombstone is a later
          // write of that field. UNVERIFIED that the server takes it from a device; the answer is recorded.
          const op = buildOp({
            id: `op-${String(wall)}`,
            entity: "task",
            entityId: id,
            field: "deleted_at",
            value: wall,
            ts: wall + 5000,
            device,
          });
          const r = await postSync(kit, pair, device, 0, [op]);
          discNote(kit, `d1 ${variant} runner tombstone op status`, String(r.status));
          discNote(
            kit,
            `d1 ${variant} runner tombstone answer (first 300 chars)`,
            JSON.stringify(r.body).slice(0, 300),
          );
        } else if (variant.startsWith("3")) {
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
        // Bounded wait, no taps: the app's own op must reach the server. Polls the op pull every 2 s for up to 90 s and
        // notes when an op from another device (the app's) on the title field arrives, with its device id.
        const reconnectAt = Date.now();
        let arrived: string | undefined;
        while (Date.now() - reconnectAt < 90_000 && arrived === undefined) {
          await sleep(2000);
          const seen = await pullAll(kit, pair, device);
          const appOp = opsOnField(seen, id, "title").find((o) => o.value === appEdit && o.device !== device);
          if (appOp !== undefined) {
            arrived = `after ${String(Math.round((Date.now() - reconnectAt) / 1000))} s, app device id length ${String(appOp.device.length)}, device differs from the runner: ${String(appOp.device !== device)}`;
          }
        }
        discNote(kit, `d1 ${variant} app op on the server`, arrived ?? "not seen within 90 s");

        const rest = await owner.getTask(id);
        discNote(kit, `d1 ${variant} REST read status`, String(rest.status));
        discNote(kit, `d1 ${variant} REST read title`, String((rest.body as { title?: unknown }).title));
        const pull: SyncPull = await pullAll(kit, pair, device);
        const label = (v: unknown): string =>
          v === appEdit
            ? "app-edit"
            : v === `${title}-runner`
              ? "runner-edit"
              : v === "runner note"
                ? "runner-note"
                : "other";
        for (const o of pull.ops) {
          discNote(
            kit,
            `d1 ${variant} op`,
            JSON.stringify({
              entity: o.entity,
              entityId: o.entityId === id ? "T" : "other",
              field: o.field,
              value: label(o.value),
              ts: o.ts,
              deviceIsRunner: o.device === device,
              deviceIsServer: o.device.startsWith("server"),
            }),
          );
        }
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
        await tapOn(browser, OT.openMenu, { ...kit.common, name: "open menu (drawer shows the sync status)" }).catch(
          () => {
            discNote(kit, `d1 ${variant} open menu`, "not tapped");
          },
        );
        await sleep(2000);
        const afterSource = await discDump(browser, `d1-${variant}-after`);
        // Labels from web/src/app/SyncStatus.tsx: 'Synced', '{n} pending', 'Syncing…', 'Offline', 'Sync error', 'Not synced yet'.
        // The 'up to date' text of the case list is IssuesPanel.tsx (integrations), not the sync status: recorded as a correction.
        const labels = ["Synced", "pending", "Syncing", "Offline", "Sync error", "Not synced"];
        const shown = labels.filter((l) => afterSource.includes(l));
        discNote(kit, `d1 ${variant} sync status labels in the dump`, JSON.stringify(shown));
        discNote(kit, `d1 ${variant} up to date text in the dump`, String(afterSource.includes("Up to date")));
      });
    });
  }
});
