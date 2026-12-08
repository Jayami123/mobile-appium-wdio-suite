import { randomBytes } from "node:crypto";
import { browser } from "@wdio/globals";
import { shell, typeByKeys } from "../../../../src/oracles/adb.js";
import { closeKit, login, openApp, openKit, sleep, withCase, type Kit } from "../../../../src/mobile/opentodo/kit.js";
import { OTX } from "../../../../src/mobile/opentodo/lane1-screens.js";
import { removeTasksTitled, sentinel } from "../../../../src/mobile/opentodo/sentinel.js";
import { opsOnField } from "../../../../src/mobile/opentodo/sync-pull.js";
import { runnerDeviceId } from "../../../../src/mobile/opentodo/sync-ops.js";
import { idOf, pullAll } from "../../../../src/mobile/opentodo/sync-client.js";
import { waitReady } from "../../../../src/mobile/ready.js";
import { tapOn } from "../../../../src/mobile/typing.js";
import { discDump, discLine, discStop } from "./support.js";
import { imeShown } from "./enc-support.js";

/**
 * TEMPORARY discovery (remove before the PR is marked ready). OpenTodo lane 3, job p3-ot-l3-disc-commit, probe d10: which action
 * COMMITS a title edit in the task detail (web/src/app/TitleField.tsx commits on Enter (keydown) or when the field is left).
 * One fresh task per variant, the title typed by key codes while the phone is offline (proxy block), then ONE commit action:
 *   enter-66        keyevent 66 (Enter)
 *   numpad-160      keyevent 160 (KEYCODE_NUMPAD_ENTER)
 *   back-to-list    tap "Back to the list" (leaves the view: the field is left)
 *   details-tap     tap the "Details" section control (another control: blurs the field)
 *   back-once       BACK once, only while the input method reports itself shown (hides the keyboard)
 * The state oracle is NOT the field: the list row (after back-to-list), the header text, and above all the app's op with the
 * new value on the server after the reconnect (the commit creates it). Each variant is recorded; nothing is graded here.
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

const ALL = ["enter-66", "numpad-160", "back-to-list", "details-tap", "back-once"] as const;

// The job selects its variants through P3_COMMIT_VARIANTS (a comma list); the default is all of them.
const SELECTED = new Set((process.env["P3_COMMIT_VARIANTS"] ?? ALL.join(",")).split(","));
const VARIANTS = ALL.filter((v) => SELECTED.has(v));

async function commitAction(v: (typeof VARIANTS)[number]): Promise<void> {
  if (v === "enter-66") await shell("input keyevent 66");
  if (v === "numpad-160") await shell("input keyevent 160");
  if (v === "back-to-list")
    await tapOn(browser, OTX.textContains("Back to the list"), {
      handlers: kit.common.handlers,
      log: kit.common.log,
      name: "back to the list",
    });
  if (v === "details-tap")
    await tapOn(browser, OTX.textContains("Details"), {
      handlers: kit.common.handlers,
      log: kit.common.log,
      name: "Details",
    });
  if (v === "back-once") {
    if (await imeShown()) await shell("input keyevent 4");
  }
  await sleep(2000);
}

for (const v of VARIANTS) {
  describe(`DISC d10 commit: ${v}`, () => {
    it(`records the state after ${v}`, async () => {
      await withCase(kit, `P3-OT-COMMIT-${v}`, async (c) => {
        const title = sentinel(c.prefix, v.replace(/-/g, ""));
        const newTitle = `${title}-new`;
        const owner = await login(kit, "owner");
        c.cleanup.add("proxy back to pass", () => {
          kit.proxy.setMode("pass");
          return Promise.resolve();
        });
        c.cleanup.add("remove the sentinel rows", async () => {
          await removeTasksTitled(await login(kit, "owner"), title);
          await removeTasksTitled(await login(kit, "owner"), newTitle);
        });
        const seeded = await owner.createTask({ title });
        const id = idOf(seeded.body);
        if (id === undefined) {
          discStop(kit, `d10 ${v}`, "no task id from REST");
          return;
        }
        const device = runnerDeviceId(kit.runId, `cm-${v.replace(/[^a-z0-9]/g, "")}`, randomBytes(3).toString("hex"));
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
          { what: "title field", timeoutMs: 30_000 },
        ).catch(() => undefined);
        if (field === undefined) {
          discStop(kit, `d10 ${v} title field`, "no EditText with the old title in the task view");
          return;
        }
        await field.click();
        await sleep(500);
        await shell("input keyevent 123"); // MOVE_END
        await shell(
          `input keyevent ${Array(title.length + 5)
            .fill("67")
            .join(" ")}`,
        ); // DEL
        await typeByKeys(newTitle);
        await sleep(800);
        discLine(`d10 ${v} typed`, "new title typed by key codes (offline)", kit.run.log);
        await commitAction(v);
        const afterAction = await discDump(browser, `d10-${v}-after-action`);
        discLine(
          `d10 ${v} header shows the new title`,
          String(afterAction.includes(`Complete task ${newTitle}`)),
          kit.run.log,
        );
        discLine(
          `d10 ${v} a list row or the header shows the new title`,
          String(afterAction.includes(newTitle)),
          kit.run.log,
        );
        kit.proxy.setMode("pass");
        const started = Date.now();
        let appOp = false;
        while (Date.now() - started < 90_000 && !appOp) {
          await sleep(2000);
          const pull = await pullAll(kit.rest, owner, device);
          appOp = opsOnField(pull, id, "title").some((o) => o.value === newTitle && o.device !== device);
        }
        discLine(`d10 ${v} app op with the new title reached the server`, String(appOp), kit.run.log);
      });
    });
  });
}
