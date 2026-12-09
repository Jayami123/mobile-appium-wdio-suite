import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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
 * P3-OT-SYNC-002 (case list section 6): the phone clock wrong by minutes, forwards and backwards.
 * Root (scripts/ci/ot-root.sh). The phone's automatic time is turned off, the clock is set +10 min, -10 min or left correct
 * (the control). A task is seeded by REST, the phone goes offline (fault proxy), the app edits its title, the runner edits the
 * same title as device B at its own wall time + 5 s, the phone reconnects, and the op log is pulled.
 * Oracle (case list): (-10) the final value is the runner's (the later write in real time); (+10) the app's stored op is not
 * more than 5 minutes ahead of the server (docs/sync.md lines 373-384: ops more than 5 minutes ahead are refused or clamped);
 * control: the correct clock, the final value is the runner's. The clock is read back after each set; a clock that did not
 * move is a HARNESS ERROR. The clock and automatic time are restored in an always-run hook, whatever the case did.
 */

const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;
const hostEpochSec = (): number => Math.floor(Date.now() / 1000);
const epochSec = async (): Promise<number> => Number((await shell("date +%s; true")).trim());

let kit: Kit;
let autoTimeBefore = "1";

/** Puts automatic time back, then the clock back to the runner's wall time when automatic time did not do it. */
async function restoreClock(): Promise<void> {
  await shell(`settings put global auto_time ${autoTimeBefore}; true`);
  await sleep(3000);
  const now = await epochSec();
  if (Math.abs(now - hostEpochSec()) > 60) {
    await shell(`date -s @${String(hostEpochSec())} 2>&1; true`);
  }
}

async function setEpoch(sec: number): Promise<void> {
  await shell(`date -s @${String(sec)} 2>&1; true`);
  const now = await epochSec();
  if (Math.abs(now - sec) > 15) {
    throw new Error(
      `HARNESS ERROR: the phone clock did not move (wanted ${String(sec)}, read ${String(now)}); no verdict`,
    );
  }
}

before(async () => {
  kit = await openKit();
});

after(async () => {
  await restoreClock();
  await closeKit(kit);
});

const cases: readonly { readonly id: string; readonly label: string; readonly minutes: number }[] = [
  { id: "minus-10", label: "-10 min", minutes: -10 },
  { id: "plus-10", label: "+10 min", minutes: 10 },
  { id: "control", label: "correct clock (control)", minutes: 0 },
];

describe("P3-OT-SYNC-002 phone clock wrong by minutes", () => {
  for (const cs of cases) {
    it(`${cs.label}: the offline app edit against the runner's later write`, async () => {
      await withCase(kit, "P3-OT-SYNC-002", async (c) => {
        autoTimeBefore = (await shell("settings get global auto_time; true")).trim() || "1";
        const title = sentinel(c.prefix, cs.id.replace("-", ""));
        const appValue = `${title}-app`;
        const runnerValue = `${title}-runner`;
        const owner = await login(kit, "owner");
        c.cleanup.add("remove the sentinel rows", async () => {
          await removeTasksTitled(await login(kit, "owner"), title);
          await removeTasksTitled(await login(kit, "owner"), appValue);
        });
        c.cleanup.add("restore the clock and automatic time", restoreClock);

        await shell("settings put global auto_time 0; true");
        await setEpoch((await epochSec()) + cs.minutes * 60);

        const seeded = await owner.createTask({ title });
        const id = idOf(seeded.body);
        assert.ok(id !== undefined, "seeding the task by REST");
        const device = runnerDeviceId(kit.runId, `c-${cs.id}`, randomBytes(3).toString("hex"));
        await openApp(browser, kit, "owner");
        await waitReady(browser, async () => (await browser.$(OTX.task(title)).isDisplayed()) || undefined, {
          what: "the task on the phone",
          timeoutMs: 120_000,
        });

        // Each row starts from the same state: the proxy is put back to pass whatever the row did (a row that failed while
        // the proxy was blocked left the next row on the connect screen: run 48091453255).
        c.cleanup.add("proxy back to pass", () => {
          kit.proxy.setMode("pass");
          return Promise.resolve();
        });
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
          { what: "title field of the open task", timeoutMs: 30_000 },
        );
        // The title is typed by key codes (setValue did not change the app's state in runs 48071654796 and 48078836729):
        // click the field, move to the end, delete the old text (plus a margin), type the new title.
        await field.click();
        await sleep(500);
        await shell("input keyevent 123"); // MOVE_END
        await shell(
          `input keyevent ${Array(title.length + 5)
            .fill("67")
            .join(" ")}`,
        ); // DEL
        await typeByKeys(appValue);
        await sleep(500);
        // The app commits a title edit when the field is left: Enter (keycode 66) blurs the title field and runs the commit
        // (web/src/app/TitleField.tsx: onKeyDown Enter -> blur; onLeave -> commit; the commit needs the typed value in the
        // component state, which key events set and setValue did not). Without this key the edit stays in the field.
        await shell("input keyevent 66");
        await sleep(2000);
        // Read back the APP'S STATE: the task header ("Complete task <title> ...", the page text of the task detail) must show
        // the new title. The field itself does not count: it shows the typed text whether or not the app committed it.
        // Diagnostic only: the page after Enter is saved; the commit is judged by the app's op on the server (below).
        const afterEnter = await browser.getPageSource();
        mkdirSync(join(process.cwd(), "artifacts", "opentodo", "sync-002"), { recursive: true });
        writeFileSync(
          join(process.cwd(), "artifacts", "opentodo", "sync-002", `${cs.id}-after-enter.xml`),
          afterEnter,
          "utf8",
        );
        kit.run.log(
          `task header after Enter shows the new title: ${String(afterEnter.includes(`Complete task ${appValue}`))}`,
        );

        const op = buildOp({
          id: `op-${String(Date.now())}`,
          entity: "task",
          entityId: id,
          field: "title",
          value: runnerValue,
          ts: Date.now() + 5000,
          device,
        });
        const sent = await postSync(kit.rest, owner, device, 0, [op]);
        assert.equal(sent.status, 200, `the runner's exchange answered ${String(sent.status)}`);

        kit.proxy.setMode("pass");
        const started = Date.now();
        let appOp: { ts: number; device: string } | undefined;
        while (Date.now() - started < 90_000 && appOp === undefined) {
          await sleep(2000);
          const seen = await pullAll(kit.rest, owner, device);
          const found = opsOnField(seen, id, "title").find((o) => o.value === appValue && o.device !== device);
          if (found !== undefined) appOp = { ts: found.ts, device: found.device };
        }
        if (appOp === undefined) {
          const ops = await pullAll(kit.rest, owner, device);
          const summary = ops.ops
            .map(
              (o) =>
                `${o.field}:${o.value === appValue ? "app-edit" : o.value === runnerValue ? "runner-edit" : "other"}:${o.device === device ? "runner" : "not-runner"}`,
            )
            .join(", ");
          assert.fail(`the app's title op did not reach the server within 90 s; pulled ops: ${summary}`);
        }

        const pull = await pullAll(kit.rest, owner, device);
        assert.ok(pull.serverTime !== undefined, "the exchange answer has no serverTime");
        const serverTime = pull.serverTime;
        const aheadMs = appOp.ts - serverTime;
        const final = (await owner.getTask(id)).body as { title?: unknown };
        kit.run.log(
          `app op ts minus serverTime ms: ${String(aheadMs)}; final title is the runner's: ${String(final.title === runnerValue)}`,
        );

        if (cs.minutes > 0) {
          assert.ok(
            aheadMs <= MAX_FUTURE_SKEW_MS,
            `the app's stored op is ${String(aheadMs)} ms ahead of the server (limit 300000)`,
          );
        } else {
          assert.equal(final.title, runnerValue, "the later write (the runner's) must be the final value");
        }
      });
    });
  }
});
