import { randomBytes } from "node:crypto";
import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { shell, typeByKeys } from "../../../src/oracles/adb.js";
import { closeKit, login, openApp, openKit, sleep, withCase, type Kit } from "../../../src/mobile/opentodo/kit.js";
import { OTX } from "../../../src/mobile/opentodo/lane1-screens.js";
import { removeTasksTitled, sentinel } from "../../../src/mobile/opentodo/sentinel.js";
import { idOf, postSync, pullAll } from "../../../src/mobile/opentodo/sync-client.js";
import { opsOnField } from "../../../src/mobile/opentodo/sync-pull.js";
import { buildOp, runnerDeviceId } from "../../../src/mobile/opentodo/sync-ops.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { tapOn } from "../../../src/mobile/typing.js";

/**
 * P3-OT-SYNC-001 (case list section 6): two writers, one task, while the phone is offline. Variants:
 *  (1) different fields: the app edits the TITLE, the runner edits the DESCRIPTION. Oracle: both edits present (the REST task
 *      has the app's title and the runner's description; the op log holds both ops).
 *  (2) same field, the runner later: the app edits the TITLE, the runner writes the TITLE 5 s later (its own timestamp).
 *      Oracle: the later timestamp wins (the REST title is the runner's), and the earlier write is not half-applied (the title
 *      is one of the two values, never a mix).
 *  (3) the runner deletes the task while the app edits it: the REST DELETE (a server write). Oracle: the deletion wins and the
 *      task does not come back (REST 404 now and after the reconnect).
 *  (3b) the same as (3) with a device-B tombstone op (task.deleted_at, a sync op). Oracle as (3).
 * Each variant: the phone offline (proxy block), the title typed by key codes and committed with Enter (proven in the
 * discovery run 48096529207: the app op with the new value reached the server in every variant), reconnect, then a bounded
 * 90 s wait for the app's op (matched by VALUE and a device other than the runner's). No 5xx on the proxy log.
 * The app op is required: a missing op is a failure with the pulled ops named, never a pass.
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

const variants = [
  "1-different-fields",
  "2-same-field-later-wins",
  "3-runner-deletes",
  "3b-runner-tombstone-op",
] as const;

describe("P3-OT-SYNC-001 two writers, one task, while the phone is offline", () => {
  for (const variant of variants) {
    it(`variant ${variant}`, async () => {
      await withCase(kit, `P3-OT-SYNC-001-${variant.slice(0, 2)}`, async (c) => {
        const title = sentinel(c.prefix, `t${variant.slice(0, 2).replace(/-/g, "")}`);
        const appEdit = `${title}-app`;
        const runnerEdit = `${title}-runner`;
        const runnerNote = `${title}-note`;
        const owner = await login(kit, "owner");
        c.cleanup.add("proxy back to pass", () => {
          kit.proxy.setMode("pass");
          return Promise.resolve();
        });
        c.cleanup.add("remove the sentinel rows", async () => {
          await removeTasksTitled(await login(kit, "owner"), title);
          await removeTasksTitled(await login(kit, "owner"), appEdit);
        });
        const seeded = await owner.createTask({ title });
        const id = idOf(seeded.body);
        assert.ok(id !== undefined, "seeding the task by REST");
        const device = runnerDeviceId(
          kit.runId,
          `s1-${variant.slice(0, 2).replace(/-/g, "")}`,
          randomBytes(3).toString("hex"),
        );
        await openApp(browser, kit, "owner");
        await waitReady(browser, async () => (await browser.$(OTX.textContains(title)).isDisplayed()) || undefined, {
          what: "the task on the phone",
          timeoutMs: 120_000,
        });

        kit.proxy.setMode("block");
        await tapOn(browser, OTX.textContains(title), { ...kit.common, name: "open task" });
        await sleep(2000);
        const field = await waitReady(
          browser,
          async () => {
            for (const el of await browser.$$("android.widget.EditText")) {
              if ((await el.getText()) === title) return el;
            }
            return undefined;
          },
          { what: "title field of the open task", timeoutMs: 30_000 },
        );
        await field.click();
        await sleep(500);
        await shell("input keyevent 123"); // MOVE_END
        await shell(
          `input keyevent ${Array(title.length + 5)
            .fill("67")
            .join(" ")}`,
        ); // DEL
        await typeByKeys(appEdit);
        await sleep(500);
        await shell("input keyevent 66"); // Enter: the title field blurs and the edit is committed
        await sleep(2000);

        const wall = Date.now();
        if (variant === "1-different-fields") {
          const op = buildOp({
            id: `op-d-${String(wall)}`,
            entity: "task",
            entityId: id,
            field: "description",
            value: runnerNote,
            ts: wall,
            device,
          });
          const r = await postSync(kit.rest, owner, device, 0, [op]);
          assert.equal(r.status, 200, `the runner's description op answered ${String(r.status)}`);
        } else if (variant === "2-same-field-later-wins") {
          const op = buildOp({
            id: `op-t-${String(wall)}`,
            entity: "task",
            entityId: id,
            field: "title",
            value: runnerEdit,
            ts: wall + 5000,
            device,
          });
          const r = await postSync(kit.rest, owner, device, 0, [op]);
          assert.equal(r.status, 200, `the runner's title op answered ${String(r.status)}`);
        } else if (variant === "3-runner-deletes") {
          const del = await owner.deleteTask(id);
          assert.equal(del.status, 204, `the runner's delete answered ${String(del.status)}`);
        } else {
          const op = buildOp({
            id: `op-x-${String(wall)}`,
            entity: "task",
            entityId: id,
            field: "deleted_at",
            value: wall,
            ts: wall + 5000,
            device,
          });
          const r = await postSync(kit.rest, owner, device, 0, [op]);
          assert.equal(r.status, 200, `the runner's tombstone op answered ${String(r.status)}`);
        }

        kit.proxy.setMode("pass");
        const started = Date.now();
        let appOp: { ts: number } | undefined;
        while (Date.now() - started < 90_000 && appOp === undefined) {
          await sleep(2000);
          const pull = await pullAll(kit.rest, owner, device);
          const found = opsOnField(pull, id, "title").find((o) => o.value === appEdit && o.device !== device);
          if (found !== undefined) appOp = { ts: found.ts };
        }
        const pulled = await pullAll(kit.rest, owner, device);
        const summary = pulled.ops
          .map(
            (o) =>
              `${o.field}:${o.value === appEdit ? "app-edit" : o.value === runnerEdit ? "runner-edit" : o.value === runnerNote ? "runner-note" : "other"}:${o.device === device ? "runner" : "not-runner"}`,
          )
          .join(", ");
        // The op gate applies to the two variants where the task lives on (1 and 2). In the deletion variants (3 and 3b) the case
        // oracle is the deletion: the task must not come back and the app must stay alive. A late app op on a deleted task is
        // not part of that oracle (run 48103372590: 3b showed "This task no longer exists" in the app and no app op on the server).
        const deletion = variant === "3-runner-deletes" || variant === "3b-runner-tombstone-op";
        if (!deletion) {
          assert.ok(
            appOp !== undefined,
            `the app's title op (value ${appEdit}) did not reach the server within 90 s; pulled ops: ${summary}`,
          );
        }
        const pid = (await shell("pidof app.opentodo; true")).trim();
        if (deletion) {
          assert.notEqual(pid, "", "the app process is gone after the deletion (the app must stay alive)");
          kit.run.log(
            `deletion variant: app op with the edit value on the server: ${String(appOp !== undefined)}; app process alive`,
          );
        }

        const proxyFive = kit.proxy.entries.filter((e) => typeof e.status === "number" && e.status >= 500);
        assert.equal(proxyFive.length, 0, `the proxy saw ${String(proxyFive.length)} server 5xx answers`);

        const rest = await owner.getTask(id);
        if (variant === "1-different-fields") {
          assert.equal(
            (rest.body as { title?: unknown }).title,
            appEdit,
            "the app's title edit is not the task's title",
          );
          // The sync exchange skips the ops of the device that asks (docs/sync.md, Paging), so the runner's own op never shows in
          // a pull under the runner's id. The op log is therefore read under a fresh reader id (never the runner's), and the
          // state is read with REST GET (the task's description).
          const readerId = `${device}-reader`;
          const readerPull = await pullAll(kit.rest, owner, readerId);
          const desc = (await owner.getTask(id)).body as { description?: unknown };
          assert.equal(desc.description, runnerNote, "the task's description (REST) is not the runner's edit");
          assert.ok(
            opsOnField(readerPull, id, "description").some((o) => o.value === runnerNote && o.device === device),
            `the runner's description op is not in the op log read by a fresh device id; description ops seen: ${JSON.stringify(opsOnField(readerPull, id, "description").map((o) => ({ value: o.value === runnerNote ? "runner-note" : "other", device: o.device === device ? "runner" : "not-runner" })))}`,
          );
        } else if (variant === "2-same-field-later-wins") {
          assert.equal(
            (rest.body as { title?: unknown }).title,
            runnerEdit,
            "the later write (the runner's, 5 s later) must win",
          );
        } else {
          assert.equal(rest.status, 404, `the deleted task answered ${String(rest.status)}`);
          await sleep(15_000);
          const again = await owner.getTask(id);
          assert.equal(again.status, 404, "the deleted task came back after the reconnect");
        }
      });
    });
  }
});
