import { browser } from "@wdio/globals";
import { shell } from "../../../../src/oracles/adb.js";
import { closeKit, login, openApp, openKit, sleep, withCase, type Kit } from "../../../../src/mobile/opentodo/kit.js";
import { OTX } from "../../../../src/mobile/opentodo/lane1-screens.js";
import { removeTasksTitled, sentinel } from "../../../../src/mobile/opentodo/sentinel.js";
import { opsOnField } from "../../../../src/mobile/opentodo/sync-pull.js";
import { buildOp, runnerDeviceId } from "../../../../src/mobile/opentodo/sync-ops.js";
import { waitReady } from "../../../../src/mobile/ready.js";
import { tapOn } from "../../../../src/mobile/typing.js";
import { randomBytes } from "node:crypto";
import { discDump, discNote, discStop, idOf, postSync, pullAll } from "./support.js";

/**
 * TEMPORARY discovery (remove before the PR is marked ready). OpenTodo lane 3, job p3-ot-l3-disc-a, probe d2 (SYNC-002).
 * Root (ot-root.sh). Turn auto time off (`settings put global auto_time 0`), set the phone clock +10 min (run A) or -10 min
 * (run B), seed T, edit its title in the app while the phone is offline, edit the same title as device B at the runner's
 * wall time + 5 s, reconnect, then pull the op log: the app's op `ts` against the server's `serverTime`, and the final title.
 * The clock is restored in a cleanup that runs even when the body throws, and auto time is put back to its old value.
 * `date -s @<epoch>` on this image is UNVERIFIED: the probe reads the clock back after each set and stops if it did not move.
 */
let kit: Kit;
let autoTimeBefore = "1";

before(async () => {
  kit = await openKit();
});

after(async () => {
  await shell("settings put global auto_time " + autoTimeBefore + "; true");
  await closeKit(kit);
});

const epochSec = async (): Promise<number> => Number((await shell("date +%s; true")).trim());

async function restoreClock(): Promise<void> {
  await shell(`settings put global auto_time ${autoTimeBefore}; true`);
  await sleep(2000);
}

async function setEpoch(sec: number): Promise<boolean> {
  await shell(`date -s @${String(sec)} 2>&1; true`);
  const now = await epochSec();
  return Math.abs(now - sec) < 15;
}

async function waitRowShown(title: string): Promise<void> {
  await waitReady(browser, async () => (await browser.$(OTX.task(title)).isDisplayed()) || undefined, {
    what: `row ${title} on the phone`,
    timeoutMs: 120_000,
  });
}

for (const [label, minutes] of [
  ["+10 min", 10],
  ["-10 min", -10],
  ["control, correct clock", 0],
] as const) {
  describe(`DISC d2 SYNC-002 phone clock ${label}`, () => {
    it("records the app's op stamp and the runner's final value", async () => {
      await withCase(kit, "P3-OT-SYNC-002", async (c) => {
        autoTimeBefore = (await shell("settings get global auto_time; true")).trim() || "1";
        discNote(kit, `d2 ${label} auto_time before`, autoTimeBefore);
        const title = sentinel(c.prefix, minutes > 0 ? "plus" : minutes < 0 ? "minus" : "control");
        const appEdit = `${title}-app`;
        const owner = await login(kit, "owner");
        c.cleanup.add("restore the clock and auto time", async () => {
          await restoreClock();
          await removeTasksTitled(owner, title);
          await removeTasksTitled(owner, appEdit);
        });

        await shell("settings put global auto_time 0; true");
        const base = await epochSec();
        const skewed = base + minutes * 60;
        const set = await setEpoch(skewed);
        discNote(kit, `d2 ${label} clock set`, `${String(set)} (read back within 15 s of the target)`);
        if (!set) {
          discStop(kit, `d2 ${label}`, "date -s did not move the clock on this image");
          return;
        }

        const seeded = await owner.createTask({ title });
        const id = idOf(seeded.body);
        if (id === undefined) {
          discStop(kit, `d2 ${label}`, "no task id from the REST create");
          return;
        }
        const device = runnerDeviceId(
          kit.runId,
          `b-${minutes > 0 ? "p" : minutes < 0 ? "m" : "c"}`,
          randomBytes(3).toString("hex"),
        );
        await openApp(browser, kit, "owner");
        await waitRowShown(title);
        await discDump(browser, `d2-${label}-seeded`);

        kit.proxy.setMode("block");
        await tapOn(browser, OTX.task(title), { ...kit.common, name: "open task" });
        const field = await waitReady(
          browser,
          async () => {
            for (const el of await browser.$$("android.widget.EditText")) {
              if ((await el.getText()) === title) return el;
            }
            return undefined;
          },
          { what: "title field of the open task (lane 2 route)", timeoutMs: 30_000 },
        ).catch(() => undefined);
        if (field === undefined) {
          discStop(kit, `d2 ${label} title field`, "the lane 2 title route did not find the EditText");
          kit.proxy.setMode("pass");
          return;
        }
        await field.setValue(appEdit);
        discNote(kit, `d2 ${label} app edit at phone epoch`, String(await epochSec()));

        const wallRunner = Date.now() + 5000;
        const op = buildOp({
          id: `op-${String(wallRunner)}`,
          entity: "task",
          entityId: id,
          field: "title",
          value: `${title}-runner`,
          ts: wallRunner,
          device,
        });
        const r = await postSync(kit, owner.cookiePair, device, 0, [op]);
        discNote(kit, `d2 ${label} runner sync status`, String(r.status));

        kit.proxy.setMode("pass");
        await sleep(30_000);
        const pull = await pullAll(kit, owner.cookiePair, device);
        const serverTime = pull.serverTime;
        const appOps = opsOnField(pull, id, "title").filter((o) => o.device !== device);
        discNote(
          kit,
          `d2 ${label} app title ops (ts minus serverTime, ms)`,
          JSON.stringify(
            appOps.map((o) => ({
              ts: o.ts,
              deltaMs: serverTime === undefined ? null : o.ts - serverTime,
              device: o.device,
            })),
          ),
        );
        discNote(
          kit,
          `d2 ${label} runner op ts minus serverTime`,
          String(serverTime === undefined ? "n/a" : wallRunner - serverTime),
        );
        discNote(kit, `d2 ${label} runner rejected`, JSON.stringify(pull.rejected));
        const rest = await owner.getTask(id);
        discNote(kit, `d2 ${label} final REST title`, String((rest.body as { title?: unknown }).title));
        await discDump(browser, `d2-${label}-after`);
      });
    });
  });
}
