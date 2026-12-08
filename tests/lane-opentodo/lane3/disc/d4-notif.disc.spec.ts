import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { screenshot, shell } from "../../../../src/oracles/adb.js";
import { closeKit, login, openApp, openKit, sleep, withCase, type Kit } from "../../../../src/mobile/opentodo/kit.js";
import { OTX } from "../../../../src/mobile/opentodo/lane1-screens.js";
import { removeTasksTitled, sentinel } from "../../../../src/mobile/opentodo/sentinel.js";
import {
  exitStatusOnly,
  generatePin,
  leaks,
  maskCommand,
  scrubSource,
} from "../../../../src/mobile/opentodo/secret-scrub.js";
import { tapOn } from "../../../../src/mobile/typing.js";
import { PKG } from "../../lane2/helpers.js";
import { DISC_DIR, discDump, discLine, discStop } from "./support.js";
import { boundsOf, bringFieldAboveBar } from "./enc-support.js";

/**
 * TEMPORARY discovery (remove before the PR is marked ready). OpenTodo lane 3, job p3-ot-l3-disc-b, probe d4 (NOTIF-001).
 * Root (ot-root.sh). PIN: generated per run, masked before its first use, set and cleared with every command's output
 * discarded; success is the exit status only. The PIN is cleared in an after hook whatever happened.
 * Reminder route (same-step dumps; labels from web/src/app/RemindersField.tsx): the plain account's task (sentinel title, due
 * in about 3 minutes, UTC) is opened through its proven row; "Add reminder" opens the menu; the first preset with the exact label
 * "Before the due time" is taken from the dump; then the reminder's menu holds "Urgent" (checked toggle). Two tasks: one
 * normal, one urgent. The phone is locked; the probe waits (bounded, no taps) for both to fire, then reads the notification
 * shelf for the package (sentinel titles only) and the lock state. The encrypted account is STOPPED (lane 2 setup is PARTIAL).
 */
let kit: Kit;
let pin: string | undefined;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await clearPin();
  await closeKit(kit);
});

async function clearPin(): Promise<void> {
  if (pin === undefined) return;
  const status = (await shell(exitStatusOnly(`locksettings clear --old ${pin}`))).trim();
  discLine("d4 PIN cleared, exit status", status, kit.run.log);
  pin = undefined;
  await shell("input keyevent 224; true");
}

/** Returns the page source with the PIN scrubbed (the PIN is not on screen, but scrubbing is the rule). */
async function dumpScrubbed(name: string): Promise<string> {
  mkdirSync(DISC_DIR, { recursive: true });
  const source = scrubSource(await browser.getPageSource(), pin === undefined ? [] : [pin]);
  writeFileSync(join(DISC_DIR, `${name}.xml`), source, "utf8");
  return source;
}

function dueNowPlus(minutes: number): { date: string; time: string } {
  const at = new Date(Date.now() + minutes * 60_000);
  const iso = at.toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

async function openTaskAndReminderMenu(title: string, label: string): Promise<boolean> {
  // Run 48115101295 (7b9713a) resolved textContains(title) to three elements (the row button, its Complete toggle and the
  // title text). The row is the Button whose text holds the title: the first of those is tapped, the count is logged.
  const rows = await browser.$$(`//android.widget.Button[contains(@text, "${title}")]`);
  kit.run.log(`d4 ${label} task row buttons: ${String(rows.length)}`);
  const row = rows[0];
  if (row === undefined) {
    discStop(kit, `d4 ${label} task row`, "no clickable Button whose text holds the title");
    return false;
  }
  await row.click();
  await sleep(1500);
  let source = await dumpScrubbed(`d4-${label}-task-open`);
  // The task view's control is the exact button "Reminder" (SYNC-002 failure page of run 48085040902: bounds [213,385][304,394],
  // at the bottom edge). If it is not in the dump, the sheet is swiped up once (evidence-first) and dumped again.
  if (!source.includes('text="Reminder"')) {
    await shell("input swipe 160 560 160 300 400");
    await sleep(1000);
    source = await dumpScrubbed(`d4-${label}-task-open-scrolled`);
  }
  if (!source.includes('text="Reminder"')) {
    discStop(
      kit,
      `d4 ${label} Reminder button`,
      "no Button with the exact text Reminder in the task view, even after one swipe",
    );
    return false;
  }
  // The control may sit under the bottom bar (the same overlap as the passphrase field): bring it above the bar, then tap its
  // centre from the fresh bounds with input tap.
  const box = await bringFieldAboveBar(kit.run.log, (n) => n.includes('text="Reminder"'));
  if (box === undefined) {
    discStop(kit, `d4 ${label} Reminder control bounds`, "the Reminder control cannot be brought above the bottom bar");
    return false;
  }
  await shell(`input tap ${String(Math.round((box[0] + box[2]) / 2))} ${String(Math.round((box[1] + box[3]) / 2))}`);
  await sleep(1500);
  // The Reminder control opens the task's "When" dialog (run 48118177463, d4-normal-reminder-popover.xml): its tabs are "Do on",
  // "Start", "Deadline", "Repeat" and "Reminders", and the presets sit behind the "Add reminder" button of the Reminders tab.
  // Each step is tapped by its fresh bounds from the dump before it, and dumped.
  const popover = await dumpScrubbed(`d4-${label}-reminder-popover`);
  const tab = boundsOf(popover, (n) => n.includes('text="Reminders"') && n.includes('clickable="true"'));
  if (tab === undefined) {
    discStop(kit, `d4 ${label} Reminders tab`, "no clickable Reminders tab in the popover dump");
    return false;
  }
  await tapBox(tab);
  await sleep(1000);
  const tabbed = await dumpScrubbed(`d4-${label}-reminders-tab`);
  const add = boundsOf(tabbed, (n) => n.includes('text="Add reminder"') && n.includes('class="android.widget.Button"'));
  if (add === undefined) {
    discStop(kit, `d4 ${label} Add reminder`, "no Add reminder button in the Reminders tab dump");
    return false;
  }
  await tapBox(add);
  await sleep(1500);
  // The presets are taken from the dump; the preset is tapped only when its exact text is there.
  const presets = await dumpScrubbed(`d4-${label}-add-reminder`);
  // Run 48151072338 (d4-normal-add-reminder.xml): the presets are MenuItems under "BEFORE THE DUE TIME": "At due time",
  // "10 minutes before", "30 minutes before", "1 hour before", "1 day before", "Custom…", "At a time…". "At due time" is used.
  const preset = presets.includes('text="At due time"');
  discLine(`d4 ${label} preset 'At due time' in the dump after Add reminder`, String(preset), kit.run.log);
  if (!preset) {
    discStop(
      kit,
      `d4 ${label} preset`,
      "no 'At due time' item after Add reminder (see d4-<label>-add-reminder.xml for the labels shown)",
    );
    return false;
  }
  await browser.$('android=new UiSelector().text("At due time")').click();
  await sleep(2000);
  return true;
}

/** Taps the centre of a box from a fresh dump (input tap). */
async function tapBox(box: [number, number, number, number]): Promise<void> {
  await shell(`input tap ${String(Math.round((box[0] + box[2]) / 2))} ${String(Math.round((box[1] + box[3]) / 2))}`);
}

/**
 * Returns to the Today list after a task's reminder step: a dialog's Close button (from the dump) when one is shown, then BACK,
 * until the Today page shows the other row. Each attempt is dumped; bounded to 3 attempts.
 */
async function backToToday(otherTitle: string, label: string): Promise<boolean> {
  // Run 48155927301: the first BACK landed on the notification permission dialog ("Allow OpenTodo to send you notifications?"),
  // then on the When dialog, then on the task view (its Today tab). The permission is answered ALLOW (the shelf needs it),
  // the Close button is tapped on a dialog, BACK otherwise. Bounded to 6 attempts, each dumped.
  for (let i = 0; i < 6; i += 1) {
    const source = await dumpScrubbed(`d4-${label}-back-${String(i)}`);
    if (source.includes(`${otherTitle} `) && !source.includes('text="Add reminder"') && !source.includes('text="When"'))
      return true;
    const allow = boundsOf(source, (n) => n.includes('text="ALLOW"') && n.includes('class="android.widget.Button"'));
    const close = boundsOf(source, (n) => n.includes('text="Close"') && n.includes('class="android.widget.Button"'));
    if (allow !== undefined) {
      discLine(`d4 ${label} notification permission`, "ALLOW tapped (dump recorded)", kit.run.log);
      await tapBox(allow);
    } else if (close !== undefined) await tapBox(close);
    else await shell("input keyevent 4");
    await sleep(1500);
  }
  return false;
}

describe("DISC d4 NOTIF-001: reminders on a locked phone", () => {
  it("plain account: a normal and an urgent reminder, lock, wait, notification shelf", async () => {
    await withCase(kit, "P3-OT-NOTIF-001", async (c) => {
      const normal = sentinel(c.prefix, "normal");
      const urgent = sentinel(c.prefix, "urgent");
      const owner = await login(kit, "owner");
      c.cleanup.add("remove the sentinel rows", async () => {
        await removeTasksTitled(owner, normal);
        await removeTasksTitled(owner, urgent);
      });
      const due = dueNowPlus(3);
      for (const title of [normal, urgent]) {
        const r = await owner.createTask({ title, due: { date: due.date, time: due.time, tz: "UTC" } });
        discLine(
          `d4 create ${title.endsWith("urgent") ? "urgent" : "normal"} task status`,
          String(r.status),
          kit.run.log,
        );
      }
      await openApp(browser, kit, "owner");
      // Tasks with a due date are listed in Today (run 47754081620: they were not in the Inbox list). The Today destination is
      // proven in lane 1 (OTX.destination). The rows are then found by title in the Today list.
      await tapOn(browser, OTX.destination("Today"), { ...kit.common, name: "Today" });
      await sleep(3000);
      await discDump(browser, "d4-today");
      // Run 48106774843: the Today dump lists both reminder rows (their text is "<title> 16:43"), while the isDisplayed check
      // failed and the Upcoming fallback then opened a page with no rows. The wait is therefore on the page text (dump), with
      // no fallback tap. Bounded: 120 s, one dump per 5 s.
      const todayStart = Date.now();
      let inToday = false;
      while (!inToday && Date.now() - todayStart < 120_000) {
        inToday = (await browser.getPageSource()).includes(`${urgent} `);
        if (!inToday) await sleep(5000);
      }
      discLine("d4 urgent row in Today (page text)", String(inToday), kit.run.log);
      if (!inToday) {
        discStop(
          kit,
          "d4 Today rows",
          "the reminder rows are not in the Today page text within 120 s (see d4-today.xml)",
        );
        return;
      }

      const ok = await openTaskAndReminderMenu(normal, "normal");
      if (ok) {
        discLine("d4 normal reminder added", "preset tapped (dump recorded)", kit.run.log);
      }
      // Run 48118177463: after the normal popover the app was not on the Today list (the urgent Button lookup found nothing).
      // Back to Today first, dumped, and only then the urgent row.
      const back = ok && (await backToToday(urgent, "normal"));
      discLine("d4 back on Today before the urgent task", String(back), kit.run.log);
      const urgentReady = back && (await openTaskAndReminderMenu(urgent, "urgent"));
      if (urgentReady) {
        // The chip's menu trigger is labelled "Actions for reminder <name>" (RemindersField.tsx, the time chip menu).
        // Run 48162370298: the urgent task view was dumped before the preset (no chip yet), and the lookup used the text
        // attribute only. The dump after the preset is recorded, and the trigger is matched by text or content-desc.
        await dumpScrubbed("d4-urgent-after-preset");
        const chip = browser.$(
          '//*[contains(@text, "Actions for reminder") or contains(@content-desc, "Actions for reminder")]',
        );
        if (!(await chip.isExisting())) {
          discStop(kit, "d4 urgent chip", "no 'Actions for reminder' trigger (text or content-desc) in the task view");
        } else {
          await chip.click();
          await sleep(1500);
          await dumpScrubbed("d4-urgent-chip-menu");
          if (await browser.$(OTX.textContains("Urgent")).isExisting()) {
            await browser.$(OTX.textContains("Urgent")).click();
            await sleep(1500);
            discLine("d4 urgent toggled", "tapped the Urgent item of the chip menu", kit.run.log);
          } else {
            discStop(kit, "d4 urgent item", "no Urgent item in the chip menu dump");
          }
        }
      }

      // PIN: generated, masked before first use, set with the output discarded.
      const generated = generatePin();
      process.stdout.write(maskCommand(generated));
      pin = generated;
      const setStatus = (await shell(exitStatusOnly(`locksettings set-pin ${generated}`))).trim();
      discLine("d4 PIN set, exit status", setStatus, kit.run.log);

      await shell("input keyevent 26; true");
      await sleep(2000);
      await shell("input keyevent 26; true");
      const window = await shell("dumpsys window | grep -E 'isKeyguardShowing|mDreamingLockscreen' | head -2; true");
      discLine("d4 keyguard state", window.trim().replace(/\s+/g, " ").slice(0, 200), kit.run.log);

      // Bounded wait for both to fire (no taps): the notification shelf is read every 60 s, up to 6 min.
      const deadline = Date.now() + 360_000;
      let shelf = "";
      while (Date.now() < deadline) {
        await sleep(60_000);
        shelf = await shell(`dumpsys notification --noredact 2>&1 | grep -A3 "${PKG}" | head -120; true`);
        if (shelf.includes(normal) && shelf.includes(urgent)) break;
      }
      const scrubbedShelf = scrubSource(shelf, [generated]);
      mkdirSync(DISC_DIR, { recursive: true });
      writeFileSync(join(DISC_DIR, "d4-notification-shelf.txt"), scrubbedShelf, "utf8");
      discLine("d4 shelf shows normal title", String(shelf.includes(normal)), kit.run.log);
      discLine("d4 shelf shows urgent title", String(shelf.includes(urgent)), kit.run.log);
      discLine("d4 shelf leaks the PIN", String(leaks(shelf, [generated])), kit.run.log);
      try {
        writeFileSync(join(DISC_DIR, "d4-lock-screen.png"), await screenshot());
      } catch {
        discLine("d4 lock-screen screenshot", "unavailable", kit.run.log);
      }
    });
  });

  it("encrypted account: stopped (lane 2 setup is PARTIAL, see d8)", () => {
    discStop(kit, "d4 encrypted account", "lane 2 P3-OT-MASVS-002 setup is PARTIAL; d8 investigates it");
  });
});
