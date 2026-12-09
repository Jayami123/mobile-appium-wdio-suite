import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { screenshot, shell } from "../../../src/oracles/adb.js";
import { closeKit, login, openApp, openKit, sleep, withCase, type Kit } from "../../../src/mobile/opentodo/kit.js";
import { OT_HANDLERS_ALLOW_NOTIFICATIONS } from "../../../src/mobile/opentodo/screens.js";
import { forceStop } from "../../../src/mobile/opentodo/display.js";
import { removeTasksTitled, sentinel } from "../../../src/mobile/opentodo/sentinel.js";
import { idOf, postSync, pullAll } from "../../../src/mobile/opentodo/sync-client.js";
import { buildOp, nextStamp, runnerDeviceId, type SyncOp } from "../../../src/mobile/opentodo/sync-ops.js";
import { exitStatusOnly, generatePin, maskCommand, scrubSource } from "../../../src/mobile/opentodo/secret-scrub.js";
import { reminderRecords, type ReminderRecord } from "../../../src/mobile/opentodo/reminder-shelf.js";

/**
 * P3-OT-NOTIF-001 (case list section 6, docs/plans/2026-12-07-p3-ot-lane3.md): a normal and an urgent reminder on a locked phone.
 * Precondition, proven and asserted (not assumed): the app is cleared, its first launch shows the notification prompt, and the
 * prompt is ALLOWED through the product's own dialog (the deny handler of the shared table is not used here, see settle.ts);
 * the app's channel importance must then not be NONE and `appops get` must say allow.
 * Reminders: two absolute reminders written through the sync log as the runner's device, due about 90 s after the write (the
 * app schedules them from the pulled ops; the alarms are read from `dumpsys alarm`). Then the phone is locked with a generated
 * PIN (masked; exit status only), and the notification records of the package are read from `dumpsys notification --noredact`.
 * Oracle (the source: Reminders.kt 195-208 and 219-237; ReminderSchedule.kt showTitle): the urgent reminder's lock-screen
 * version is the public version titled "Reminder", and the sentinel title is not in it. The normal reminder's record is
 * recorded (title, visibility, public version present or not), not asserted beyond its existence. The PIN is cleared after.
 */
let kit: Kit;
let pin: string | undefined;

before(async () => {
  kit = await openKit();
  // The notification prompt is allowed by this flow (the shared table denies it; see screens.ts).
  kit.common.handlers.splice(0, kit.common.handlers.length, ...OT_HANDLERS_ALLOW_NOTIFICATIONS);
});

after(async () => {
  await clearPin();
  await closeKit(kit);
});

async function clearPin(): Promise<void> {
  if (pin === undefined) return;
  const status = (await shell(exitStatusOnly(`locksettings clear --old ${pin}`))).trim();
  kit.run.log(`NOTIF-001 PIN cleared, exit status ${status}`);
  pin = undefined;
  await shell("input keyevent 224; true");
}

const DIR = join(process.cwd(), "artifacts", "opentodo", "notif-001");

type Bounds = [number, number, number, number];

/** The bounds of the first node of a page source that matches `pick` (the node's attributes, as one string). */
function boundsOfNode(source: string, pick: (node: string) => boolean): Bounds | undefined {
  for (const node of source.split("<")) {
    if (!pick(node)) continue;
    const m = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node);
    if (m !== null) return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  }
  return undefined;
}

async function tapBounds(b: Bounds): Promise<void> {
  await shell(`input tap ${String(Math.round((b[0] + b[2]) / 2))} ${String(Math.round((b[1] + b[3]) / 2))}; true`);
}

/**
 * The permission precondition, through the product's own reminder route on a THROWAWAY task (the selectors are those of the
 * disc-k dumps of runs 48155927301 and 48166130402: the task row Button, the "Reminder" Button, the "Reminders" tab, the "Add
 * reminder" Button, the "At due time" MenuItem; the dialog's "ALLOW" Button). Every step is dumped and tapped by its fresh bounds.
 * A missing step stops the case with a labelled HARNESS error (not a product verdict). The throwaway task is removed by the
 * caller's cleanup.
 */
async function allowNotificationsThroughTheReminderRoute(
  title: string,
  log: (line: string) => void,
  dir: string,
): Promise<void> {
  const dump = async (name: string): Promise<string> => {
    const src = await browser.getPageSource();
    writeFileSync(join(dir, `precondition-${name}.xml`), scrubSource(src, []), "utf8");
    return src;
  };
  // The due task is listed under Today: the Today tab is tapped by its bounds from the dump first.
  const home = await browser.getPageSource();
  const today = boundsOfNode(home, (n) => n.includes('class="android.widget.Button"') && n.includes('text="Today"'));
  if (today === undefined) throw new Error("HARNESS ERROR: no Today tab on the page (the bottom bar is not shown)");
  await tapBounds(today);
  await sleep(2000);
  const rows = await browser.$$(`//android.widget.Button[contains(@text, "${title}")]`);
  const row = rows[0];
  if (row === undefined) throw new Error("HARNESS ERROR: the throwaway task row is not on the Inbox");
  await row.click();
  await sleep(1500);
  let src = await dump("a-task-open");
  const reminder = boundsOfNode(
    src,
    (n) => n.includes('class="android.widget.Button"') && n.includes('text="Reminder"'),
  );
  if (reminder === undefined)
    throw new Error("HARNESS ERROR: no Reminder button in the task view (precondition-a-task-open.xml)");
  await tapBounds(reminder);
  await sleep(1500);
  src = await dump("b-popover");
  const tab = boundsOfNode(src, (n) => n.includes('text="Reminders"') && n.includes('clickable="true"'));
  if (tab === undefined)
    throw new Error("HARNESS ERROR: no Reminders tab in the When dialog (precondition-b-popover.xml)");
  await tapBounds(tab);
  await sleep(1000);
  src = await dump("c-reminders-tab");
  const add = boundsOfNode(
    src,
    (n) => n.includes('class="android.widget.Button"') && n.includes('text="Add reminder"'),
  );
  if (add === undefined)
    throw new Error("HARNESS ERROR: no Add reminder button in the Reminders tab (precondition-c-reminders-tab.xml)");
  await tapBounds(add);
  await sleep(1500);
  src = await dump("d-add-reminder");
  if (!src.includes('text="At due time"'))
    throw new Error("HARNESS ERROR: no At due time preset (precondition-d-add-reminder.xml)");
  await browser.$('android=new UiSelector().text("At due time")').click();
  await sleep(2000);
  // Stage after the preset (run 48220847364 had no dump here): the reminder row and the permission dialog, both logged.
  const channel = async (): Promise<string> =>
    (await shell("dumpsys notification 2>&1 | grep -E 'AppSettings: app.opentodo' | head -2; true")).trim();
  src = await dump("f-after-preset");
  log(`NOTIF-001 precondition after the preset: channel ${await channel()}`);
  const reminderRowSeen = /At due time|reminder/i.test(src) && !src.includes('text="Add reminder"');
  log(`NOTIF-001 precondition after the preset: reminder surface present ${String(reminderRowSeen)}`);
  let prompt = boundsOfNode(src, (n) => n.includes('class="android.widget.Button"') && n.includes('text="ALLOW"'));
  // BACK only while the task view or a dialog is still up; stop once the Inbox is showing. The app requests the permission
  // when the reminder is saved (disc-k), so the dialog is looked for after the preset and after each BACK.
  for (let i = 0; i < 3 && prompt === undefined && !src.includes('text="Inbox"'); i += 1) {
    await shell("input keyevent 4; true");
    await sleep(2000);
    src = await dump(`e-back-${String(i)}`);
    log(`NOTIF-001 precondition after BACK ${String(i)}: channel ${await channel()}`);
    prompt = boundsOfNode(src, (n) => n.includes('class="android.widget.Button"') && n.includes('text="ALLOW"'));
  }
  if (prompt === undefined) {
    if ((await channel()).length > 0 && !/importance=NONE/.test(await channel())) {
      log("NOTIF-001 precondition: the channel is not NONE without the dialog (already allowed)");
      return;
    }
    throw new Error(
      "HARNESS ERROR: no permission dialog after the preset and BACK, and the channel is NONE (precondition-f-after-preset.xml, precondition-e-back-*.xml)",
    );
  }
  await tapBounds(prompt);
  log("NOTIF-001 precondition: ALLOW tapped on the permission dialog (by its bounds)");
  await sleep(1500);
  // The channel must leave NONE; polled for up to 30 s, logged.
  for (let t = 0; t < 15; t += 1) {
    const state = (
      await shell("dumpsys notification 2>&1 | grep -E 'AppSettings: app.opentodo' | head -2; true")
    ).trim();
    log(`NOTIF-001 precondition channel poll ${String(t)}: ${state}`);
    if (state.length > 0 && !/importance=NONE/.test(state)) return;
    await sleep(2000);
  }
  throw new Error("HARNESS ERROR: the channel is still NONE after the permission was allowed");
}

describe("P3-OT-NOTIF-001 reminders on a locked phone (plain account)", () => {
  it("a normal and an urgent reminder: the notification records and the lock-screen version", async () => {
    await withCase(kit, "P3-OT-NOTIF-001", async (c) => {
      mkdirSync(DIR, { recursive: true });
      const log = kit.run.log;
      const owner = await login(kit, "owner");
      const normal = sentinel(c.prefix, "normal");
      const urgent = sentinel(c.prefix, "urgent");
      c.cleanup.add("remove the sentinel rows", async () => {
        await removeTasksTitled(await login(kit, "owner"), normal);
        await removeTasksTitled(await login(kit, "owner"), urgent);
      });
      const normalId = idOf((await owner.createTask({ title: normal })).body);
      const urgentId = idOf((await owner.createTask({ title: urgent })).body);
      if (normalId === undefined || urgentId === undefined) throw new Error("HARNESS ERROR: a seeded task has no id");

      // Fresh app state: cleared, so the first launch shows the notification prompt (pm clear also revokes runtime permissions).
      await forceStop("app.opentodo");
      await shell("pm clear app.opentodo 2>&1; echo rc=$?");

      const throwawayTitle = sentinel(c.prefix, "throwaway");
      c.cleanup.add("remove the throwaway task", async () => {
        await removeTasksTitled(await login(kit, "owner"), throwawayTitle);
      });
      // "At due time" is relative to the due time: the throwaway task needs a due date, or the reminder is not saved (run
      // 48223284224: the Reminders list stayed empty after the preset). Due tasks are listed under Today (disc-k evidence).
      const dueAt = new Date(Date.now() + 3 * 60_000).toISOString();
      await owner.createTask({
        title: throwawayTitle,
        due: { date: dueAt.slice(0, 10), time: dueAt.slice(11, 16), tz: "UTC" },
      });
      await openApp(browser, kit, "owner");
      // Permission precondition by the product's own route (the throwaway task), before the oracle reminders are written.
      await allowNotificationsThroughTheReminderRoute(throwawayTitle, log, DIR);
      // Alarm lifecycle evidence: the AlarmManager and receiver lines of the log, read after sign-in (run 48212743149 showed an
      // alarm_cancelled reason before the lock).
      writeFileSync(
        join(DIR, "logcat-alarms.txt"),
        await shell("logcat -d -t 400 2>/dev/null | grep -iE 'opentodo|AlarmManager' | tail -80; true"),
        "utf8",
      );
      // Precondition, asserted: the prompt was allowed, the channels are not NONE, and the appops mode is allow.
      // Run 48216875620: the prompt was not answered (appops ignore, channel NONE userSet=false). The prompt is awaited here:
      // polled for up to 30 s, ALLOW tapped by the bounds of its button when it is on the page, and the wait ends as soon as
      // the channel is not NONE. The page is dumped when the prompt is not seen, so the cause is in the artifacts.
      const channelState = async (): Promise<string> =>
        (await shell("dumpsys notification 2>&1 | grep -E 'AppSettings: app.opentodo' | head -2; true")).trim();
      let promptSeen = false;
      for (let t = 0; t < 15; t += 1) {
        const src = await browser.getPageSource();
        const m =
          /<[^>]*text="ALLOW"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(src) ??
          /<[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"[^>]*text="ALLOW"/.exec(src);
        if (m !== null) {
          promptSeen = true;
          const cx = Math.round((Number(m[1]) + Number(m[3])) / 2);
          const cy = Math.round((Number(m[2]) + Number(m[4])) / 2);
          await shell(`input tap ${String(cx)} ${String(cy)}; true`);
          log(`NOTIF-001 notification prompt: ALLOW tapped by its bounds (poll ${String(t)})`);
          await sleep(1500);
        }
        const state = await channelState();
        if (state.length > 0 && !/importance=NONE/.test(state)) break;
        await sleep(2000);
      }
      if (!promptSeen) {
        writeFileSync(join(DIR, "prompt-not-seen.xml"), scrubSource(await browser.getPageSource(), []), "utf8");
        log("NOTIF-001 notification prompt: not seen in 30 s (page saved as prompt-not-seen.xml)");
      }
      const appops = (await shell("appops get app.opentodo POST_NOTIFICATION 2>&1; true")).trim();
      log(`NOTIF-001 appops: ${appops}`);
      const settings = (
        await shell("dumpsys notification 2>&1 | grep -E 'AppSettings: app.opentodo' | head -2; true")
      ).trim();
      log(`NOTIF-001 channel state: ${settings}`);
      // "No operations." is the default (allowed) state; "ignore" or "deny" is a user block and stops the case.
      if (/ignore|deny/i.test(appops) || !/allow|No operations/i.test(appops))
        throw new Error(`HARNESS ERROR: the notification appops mode is not allowed: ${appops}`);
      if (/importance=NONE/.test(settings) || settings.length === 0)
        throw new Error(`HARNESS ERROR: the package's notifications are not enabled: ${settings}`);

      // The reminders are written after the sign-in and the precondition: the first sync of the sign-in cancelled the alarms
      // of the earlier run (48214947405: alarm_cancelled about 13 s after the post). Then the app is relaunched, so it pulls
      // the ops at its start and schedules them.
      const fireAt = Date.now() + 90_000;
      const device = runnerDeviceId(kit.runId, "notif001", randomBytes(3).toString("hex"));
      const ops: SyncOp[] = [];
      let last = 0;
      for (const [i, [taskId, urgentFlag]] of [
        [normalId, false],
        [urgentId, true],
      ].entries()) {
        const entityId = `rem-n001-${String(i)}-${randomBytes(3).toString("hex")}`;
        const fields: [string, unknown][] = [
          ["task_id", taskId],
          ["kind", "absolute"],
          ["fire_at", fireAt],
          ["urgent", urgentFlag],
        ];
        for (const [field, value] of fields) {
          const ts = nextStamp(Date.now() + 1000, last);
          last = ts;
          ops.push(buildOp({ id: `${entityId}-${field}`, entity: "reminder", entityId, field, value, ts, device }));
        }
      }
      const sent = await postSync(kit.rest, owner, device, 0, ops);
      log(`NOTIF-001 sync answer status ${String(sent.status)}`);
      // The answer's applied and rejected lists: the reminder ops must be applied, not refused (run 48212743149: the alarms were
      // scheduled, then cancelled, so the answer is read before judging the scheduling).
      const answer = (sent.body ?? {}) as { applied?: unknown; rejected?: unknown; duplicates?: unknown };
      log(`NOTIF-001 sync applied: ${JSON.stringify(answer.applied ?? null).slice(0, 300)}`);
      log(`NOTIF-001 sync rejected: ${JSON.stringify(answer.rejected ?? null).slice(0, 300)}`);
      if (sent.status !== 200) throw new Error(`HARNESS ERROR: the runner's exchange answered ${String(sent.status)}`);
      await forceStop("app.opentodo");
      await shell("am start -n app.opentodo/.MainActivity 2>&1; true");
      await sleep(15_000);
      // Alarms: read the package's alarm lines in full (the runner reads them; no taps).
      writeFileSync(
        join(DIR, "alarm-before-lock.txt"),
        await shell("dumpsys alarm 2>&1 | grep -A12 'app.opentodo'; true"),
        "utf8",
      );

      // Lock with a generated PIN (masked before use; the exit status only), then wait past the fire time.
      // Preconditions for the alarm delivery on a locked phone (logged): the exact-alarm state, the Doze whitelist, and the exact
      // alarm grant (appops) on this emulator image. Run 48230392608: the alarms fired and were removed, the receiver was silent.
      log(
        `NOTIF-001 exact alarm before: ${(await shell("appops get app.opentodo SCHEDULE_EXACT_ALARM 2>&1; appops get app.opentodo USE_EXACT_ALARM 2>&1; true")).trim().replace(/\s+/g, " ")}`,
      );
      log(
        `NOTIF-001 deviceidle whitelist: ${(await shell("cmd deviceidle whitelist +app.opentodo 2>&1; true")).trim()}`,
      );
      log(
        `NOTIF-001 exact alarm grant: ${(await shell("cmd appops set app.opentodo SCHEDULE_EXACT_ALARM allow 2>&1; echo rc=$?")).trim()}`,
      );
      const newPin = generatePin();
      process.stdout.write(maskCommand(newPin));
      pin = newPin;
      log(`NOTIF-001 PIN set, exit status ${(await shell(exitStatusOnly(`locksettings set-pin ${newPin}`))).trim()}`);
      await shell("input keyevent 26; true");
      await sleep(2000);
      await shell("input keyevent 26; true");
      await sleep(2000);
      const proof = await shell(
        "dumpsys window 2>&1 | grep -E 'mCurrentFocus|isKeyguardShowing|mDreamingLockscreen' | head -4; true",
      );
      log(`NOTIF-001 lock proof: ${proof.trim().replace(/\s+/g, " ").slice(0, 300)}`);
      try {
        writeFileSync(join(DIR, "lock.png"), await screenshot());
      } catch {
        log("NOTIF-001 lock screencap unavailable");
      }
      // The wait covers the sync reminders AND the throwaway task's own reminder (the positive control, due at dueAt).
      const lastFire = Math.max(fireAt, Date.parse(dueAt)) + 30_000;
      const waitMs = lastFire - Date.now();
      if (waitMs > 0) await sleep(waitMs);

      // After the wait: the alarm state (pending or gone), the app's receiver and notify lines, then the notification records.
      // The app's own ops after the wait (a fresh reader id, so the runner's device does not hide them): a delivered_at or
      // dismissed_at written by the app device means its receiver ran.
      const reader = runnerDeviceId(kit.runId, "notif001-reader", randomBytes(3).toString("hex"));
      const pulled = await pullAll(kit.rest, owner, reader);
      const appOps = pulled.ops.filter((o) => o.entity === "reminder" && o.device !== device);
      log(`NOTIF-001 reminder ops by the app device after the wait: ${String(appOps.length)}`);
      for (const o of appOps.slice(0, 12)) {
        log(`NOTIF-001 app op: field ${o.field} value ${JSON.stringify(o.value).slice(0, 60)} ts ${String(o.ts)}`);
      }
      writeFileSync(
        join(DIR, "alarm-after-wait.txt"),
        await shell("dumpsys alarm 2>&1 | grep -A4 'app.opentodo'; true"),
        "utf8",
      );
      writeFileSync(
        join(DIR, "logcat-after-wait.txt"),
        await shell(
          "logcat -d 2>/dev/null | grep -iE 'AlarmReceiver|opentodo|Reminder|notify' | grep -v 'Matched selector' | tail -150; true",
        ),
        "utf8",
      );
      // The show() guard (Reminders.kt): the runtime POST_NOTIFICATIONS grant and the notification setting, after the wait.
      // The raw post-wait evidence (run 48228600004: no AggregatedStats for app.opentodo, so no notification was posted).
      writeFileSync(
        join(DIR, "logcat-raw-after-wait.txt"),
        await shell(
          "logcat -b all -d -v threadtime 2>/dev/null | grep -iE 'opentodo|AlarmReceiver|AlarmManager|NotificationService|BroadcastQueue' | tail -300; true",
        ),
        "utf8",
      );
      writeFileSync(
        join(DIR, "broadcasts-after-wait.txt"),
        await shell("dumpsys activity broadcasts 2>&1 | grep -i -B2 -A8 'opentodo' | head -160; true"),
        "utf8",
      );
      writeFileSync(
        join(DIR, "standby-and-usage.txt"),
        await shell(
          "am get-standby-bucket app.opentodo 2>&1; dumpsys usagestats 2>&1 | grep -i -A2 'opentodo' | head -40; true",
        ),
        "utf8",
      );
      writeFileSync(
        join(DIR, "alarm-stats.txt"),
        await shell("dumpsys alarm 2>&1 | grep -i -B1 -A3 'opentodo' | head -80; true"),
        "utf8",
      );
      log(
        `NOTIF-001 AggregatedStats keys in the dump: ${(await shell('dumpsys notification --noredact 2>&1 | grep -E "key=\'" | head -12; true')).trim().replace(/\s+/g, " ")}`,
      );
      log(
        `NOTIF-001 POST_NOTIFICATIONS after the wait: ${(await shell("dumpsys package app.opentodo 2>&1 | grep -E 'POST_NOTIFICATIONS' | head -2; true")).trim()}`,
      );
      log(
        `NOTIF-001 notification setting after the wait: ${(await shell("dumpsys notification 2>&1 | grep -E 'AppSettings: app.opentodo' | head -1; true")).trim()}`,
      );
      log(
        `NOTIF-001 clock after the wait (ms): ${(await shell("date +%s%3N; true")).trim()}, normal fire ${String(fireAt)}, due ${String(Date.parse(dueAt))}`,
      );
      const full = scrubSource(await shell("dumpsys notification --noredact 2>&1; true"), [newPin]);
      writeFileSync(join(DIR, "notifications-full.txt"), full, "utf8");
      const records: ReminderRecord[] = reminderRecords(full, "app.opentodo");
      log(`NOTIF-001 records of app.opentodo: ${String(records.length)}`);
      for (const r of records) {
        log(
          `NOTIF-001 record title-present normal=${String(r.text.includes(normal))} urgent=${String(r.text.includes(urgent))} visibility=${r.visibility ?? "none"} publicVersion=${String(r.hasPublicVersion)} publicTitle=${r.publicTitle ?? "none"}`,
        );
      }

      const normalRecord = records.find((r) => r.text.includes(normal));
      const urgentRecord = records.find((r) => r.text.includes(urgent));
      if (normalRecord === undefined) throw new Error("NOTIF-001: no notification record for the normal reminder");
      if (urgentRecord === undefined) throw new Error("NOTIF-001: no notification record for the urgent reminder");
      // The urgent lock-screen version: the public version titled "Reminder", with no sentinel text in it.
      if (!urgentRecord.hasPublicVersion || urgentRecord.publicTitle !== "Reminder")
        throw new Error(
          `NOTIF-001: the urgent reminder has no public version titled "Reminder" (publicVersion=${String(urgentRecord.hasPublicVersion)}, publicTitle=${urgentRecord.publicTitle ?? "none"})`,
        );
      if (urgentRecord.publicText.includes(urgent))
        throw new Error("NOTIF-001: the sentinel text is in the urgent reminder's lock-screen version");
    });
  });
});
