import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { screenshot, shell } from "../../../../src/oracles/adb.js";
import { forceStop } from "../../../../src/mobile/opentodo/display.js";
import { closeKit, login, openApp, openKit, sleep, withCase, type Kit } from "../../../../src/mobile/opentodo/kit.js";
import { idOf, postSync } from "../../../../src/mobile/opentodo/sync-client.js";
import { buildOp, nextStamp, runnerDeviceId, type SyncOp } from "../../../../src/mobile/opentodo/sync-ops.js";
import { removeTasksTitled, sentinel } from "../../../../src/mobile/opentodo/sentinel.js";
import { exitStatusOnly, generatePin, maskCommand, scrubSource } from "../../../../src/mobile/opentodo/secret-scrub.js";
import { DISC_DIR, discLine } from "./support.js";

/**
 * TEMPORARY discovery (remove before the PR is marked ready). Plan A on the stacked branch: a reminder written through the sync
 * log as the runner's device B (not through the UI), so the app pulls it and schedules it. Two absolute reminders, due about
 * 90 s after the write: normal (urgent false) and urgent (urgent true). Evidence, in order: the sync answer status; the app's
 * alarm lines from `dumpsys alarm` (the package's lines, read every 15 s, bounded); the lock (generated PIN, masked, exit
 * status only); the notification shelf (`dumpsys notification --noredact`, the package's lines); the lock screen's UI hierarchy
 * (`uiautomator dump`). Nothing is tapped after the lock. The PIN is cleared in the after hook.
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
  discLine("a1 PIN cleared, exit status", status, kit.run.log);
  pin = undefined;
  await shell("input keyevent 224; true");
}

const DIR = join(DISC_DIR, "a1");

describe("DISC a1 plan A: reminders written through the sync log, scheduled and shown", () => {
  it("normal and urgent absolute reminders from device B: alarm, lock, shelf, lock screen", async () => {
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
      const created = await owner.createTask({ title: normal });
      const taskId = idOf(created.body);
      if (taskId === undefined) throw new Error("HARNESS ERROR: the seeded task has no id");
      const device = runnerDeviceId(kit.runId, "a1", randomBytes(3).toString("hex"));
      const fireAt = Date.now() + 90_000;
      const ops: SyncOp[] = [];
      let last = 0;
      const reminders = [
        { title: normal, urgent: false },
        { title: urgent, urgent: true },
      ];
      for (const [i, r] of reminders.entries()) {
        const entityId = `rem-a1-${String(i)}-${randomBytes(3).toString("hex")}`;
        const titleTask = i === 0 ? taskId : idOf((await owner.createTask({ title: r.title })).body);
        if (titleTask === undefined) throw new Error("HARNESS ERROR: a seeded task has no id");
        const fields: [string, unknown][] = [
          ["task_id", titleTask],
          ["kind", "absolute"],
          ["fire_at", fireAt],
          ["urgent", r.urgent],
        ];
        for (const [field, value] of fields) {
          const ts = nextStamp(Date.now() + 1000, last);
          last = ts;
          ops.push(
            buildOp({
              id: `${entityId}-${field}`,
              entity: "reminder",
              entityId,
              field,
              value,
              ts,
              device,
            }),
          );
        }
      }
      const sent = await postSync(kit.rest, owner, device, 0, ops);
      discLine("a1 sync answer status", String(sent.status), log);
      discLine("a1 sync answer keys", Object.keys((sent.body as object | null) ?? {}).join(","), log);
      if (sent.status !== 200) throw new Error(`HARNESS ERROR: the runner's exchange answered ${String(sent.status)}`);

      // Precondition (the notification permission), proven before it is relied on. Run 48178623786: appops reported
      // POST_NOTIFICATION "ignore" and `pm grant` exited 255, so no reminder notification could reach the shelf. Here the appops
      // mode is set to allow, verified by `appops get`, and the channel importance is read after the relaunch.
      const chan = async (): Promise<string> =>
        (
          await shell(
            `dumpsys notification 2>&1 | grep -A2 -E "app.opentodo" | grep -E "app.opentodo|importance=" | head -12; true`,
          )
        )
          .trim()
          .replace(/\s+/g, " ")
          .slice(0, 400);
      const apply = async (cmd: string): Promise<string> =>
        (await shell(`${cmd} 2>&1; echo rc=$?`)).trim().slice(0, 200);
      // Run 48181552372: `--user 0` left the UID mode at "ignore"; the mode is set at UID level, and the cmd form is the fallback.
      const setOut = await apply("appops set --uid app.opentodo POST_NOTIFICATION allow");
      discLine("a1 appops set --uid", setOut, log);
      if (!setOut.includes("rc=0"))
        discLine(
          "a1 appops set (cmd fallback)",
          await apply("cmd appops set --uid app.opentodo POST_NOTIFICATION allow"),
          log,
        );
      discLine("a1 appops get (must say allow)", await apply("appops get --uid app.opentodo POST_NOTIFICATION"), log);
      discLine("a1 appops get after the set", await apply("appops get app.opentodo POST_NOTIFICATION"), log);
      await openApp(browser, kit, "owner");
      // The in-app permission dialog, if the app shows it: its Allow button is tapped by the bounds from the dump.
      const dialogSource = await browser.getPageSource();
      const allowMatch =
        /<[^>]*text="ALLOW"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(dialogSource) ??
        /<[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"[^>]*text="ALLOW"/.exec(dialogSource);
      if (allowMatch !== null) {
        const l = Number(allowMatch[1]);
        const t = Number(allowMatch[2]);
        const r = Number(allowMatch[3]);
        const b = Number(allowMatch[4]);
        await shell(`input tap ${String(Math.round((l + r) / 2))} ${String(Math.round((t + b) / 2))}; true`);
        discLine("a1 in-app permission dialog", "Allow tapped by its bounds", log);
        await sleep(1500);
      } else {
        discLine("a1 in-app permission dialog", "not shown in the dump", log);
      }
      await forceStop("app.opentodo");
      await shell("am start -n app.opentodo/.MainActivity 2>&1; true");
      await sleep(8000);
      discLine("a1 channels after the relaunch", await chan(), log);
      // Channel importance: when NONE after the first launch, the app's data is cleared (the channels are recreated on the next
      // start), the app signs in again, and the app is relaunched; the importance is read again. Nothing is printed beyond the lines.
      if (/importance=NONE/.test(await chan())) {
        discLine("a1 channels NONE after the first launch", "pm clear app.opentodo, then sign in again", log);
        await forceStop("app.opentodo");
        await shell("pm clear app.opentodo 2>&1; echo rc=$?");
        await openApp(browser, kit, "owner");
        await forceStop("app.opentodo");
        await shell("am start -n app.opentodo/.MainActivity 2>&1; true");
        await sleep(8000);
        discLine("a1 channels after the clear and relaunch", await chan(), log);
      }
      const channelBlock = await shell(
        "dumpsys notification --noredact 2>&1 | grep -E 'opentodo|importance|canShowBadge' | head -40; true",
      );
      writeFileSync(join(DIR, "channels.txt"), channelBlock, "utf8");

      // Alarms: the full entry lines of the package, the device clock, read every 15 s for up to 90 s.
      let alarmRaw = "";
      for (let t = 0; t < 6; t += 1) {
        alarmRaw = await shell("dumpsys alarm 2>&1 | grep -A12 'app.opentodo'; true");
        if (/RTC_WAKEUP/.test(alarmRaw)) break;
        await sleep(15_000);
      }
      const clock = (await shell("date +%s%3N; true")).trim();
      discLine("a1 device clock (ms)", clock, log);
      discLine("a1 planned fire_at (ms)", String(fireAt), log);
      writeFileSync(join(DIR, "alarm.txt"), alarmRaw, "utf8");
      writeFileSync(join(DIR, "alarm-full.txt"), await shell("dumpsys alarm 2>&1; true"), "utf8");
      for (const line of alarmRaw
        .split("\n")
        .filter((l) => /RTC|when|opentodo/.test(l))
        .slice(0, 16)) {
        discLine("a1 alarm line", line.trim().slice(0, 220), log);
      }

      // Lock: generated PIN, masked before use, the output discarded, the exit status read.
      const newPin = generatePin();
      process.stdout.write(maskCommand(newPin));
      pin = newPin;
      discLine("a1 PIN set, exit status", (await shell(exitStatusOnly(`locksettings set-pin ${newPin}`))).trim(), log);
      await shell("input keyevent 26; true");
      await sleep(2000);
      await shell("input keyevent 26; true");
      await sleep(2000);
      // The lock proof: the keyguard state and the focused window, read before the wait.
      const proof = await shell(
        "dumpsys window 2>&1 | grep -E 'mCurrentFocus|isKeyguardShowing|mDreamingLockscreen' | head -4; true",
      );
      discLine("a1 lock proof", proof.trim().replace(/\s+/g, " ").slice(0, 300), log);
      // The lock screen as a picture (screencap through adb; no password field is read or typed here).
      try {
        writeFileSync(join(DIR, "lock.png"), await screenshot());
        discLine("a1 lock screencap", "saved", log);
      } catch {
        discLine("a1 lock screencap", "unavailable", log);
      }

      // Wait until the later fire time plus a margin, then read the package's alarms and notifications in full.
      const waitMs = fireAt + 30_000 - Date.now();
      if (waitMs > 0) await sleep(waitMs);
      const alarmsAfter = await shell("dumpsys alarm 2>&1 | grep -A12 'app.opentodo'; true");
      writeFileSync(join(DIR, "alarm-after.txt"), alarmsAfter, "utf8");
      discLine("a1 device clock after the wait (ms)", (await shell("date +%s%3N; true")).trim(), log);
      const full = await shell("dumpsys notification --noredact 2>&1; true");
      const block = full.split("\n");
      const at = block.findIndex((l) => l.includes("app.opentodo"));
      const pkgLines = at < 0 ? [] : block.slice(Math.max(0, at - 2), at + 120);
      const scrubbed = scrubSource(pkgLines.join("\n"), [newPin]);
      writeFileSync(join(DIR, "notifications-full.txt"), scrubbed, "utf8");
      discLine("a1 notification block lines", String(pkgLines.length), log);
      discLine("a1 shelf shows normal title", String(scrubbed.includes(normal)), log);
      discLine("a1 shelf shows urgent title", String(scrubbed.includes(urgent)), log);
      discLine("a1 shelf visibility lines", (scrubbed.match(/visibility=\w+/g) ?? []).slice(0, 4).join(" "), log);
      discLine(
        "a1 shelf public version lines",
        (scrubbed.match(/publicVersion=\S+/g) ?? []).slice(0, 2).join(" "),
        log,
      );

      // The lock screen: the UI hierarchy (uiautomator writes to /sdcard), the dump's own output kept.
      const dumpOut = await shell("uiautomator dump /sdcard/lock.xml 2>&1; cat /sdcard/lock.xml 2>/dev/null; true");
      const lockXml = dumpOut.includes("<hierarchy") ? dumpOut.slice(dumpOut.indexOf("<hierarchy")) : "";
      writeFileSync(join(DIR, "lock-screen.xml"), scrubSource(lockXml, [newPin]), "utf8");
      discLine(
        "a1 lock screen dump",
        lockXml.length > 0 ? `${String(lockXml.length)} bytes` : `none: ${dumpOut.trim().slice(0, 120)}`,
        log,
      );
    });
  });
});
