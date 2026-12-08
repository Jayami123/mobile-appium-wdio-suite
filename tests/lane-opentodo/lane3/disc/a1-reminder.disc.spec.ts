import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { shell } from "../../../../src/oracles/adb.js";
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

      // Precondition: run 48172698923 showed the app's channels at importance NONE (notifications switched off), so no
      // reminder text could reach the shelf. The runtime permission is granted by pm (no UI prompt), and the state is read
      // before and after. A precondition, not a product claim.
      const before = await shell("dumpsys notification 2>&1 | grep -m1 'app.opentodo' ; true");
      discLine("a1 notification line before the grant", before.trim().slice(0, 160), log);
      discLine(
        "a1 pm grant POST_NOTIFICATIONS, exit status",
        (await shell("pm grant app.opentodo android.permission.POST_NOTIFICATIONS >/dev/null 2>&1; echo $?")).trim(),
        log,
      );
      await openApp(browser, kit, "owner");
      // Bounded: the alarm lines of the package, read every 15 s for up to 90 s (no taps).
      let alarmLines = "";
      for (let t = 0; t < 6; t += 1) {
        alarmLines = await shell(`dumpsys alarm 2>&1 | grep -i opentodo | head -12; true`);
        discLine(
          `a1 alarm lines (read ${String(t)})`,
          alarmLines.trim().replace(/\s+/g, " ").slice(0, 400) || "none",
          log,
        );
        if (alarmLines.trim().length > 0) break;
        await sleep(15_000);
      }
      writeFileSync(join(DIR, "alarm.txt"), alarmLines, "utf8");
      const whenLines = await shell(
        "dumpsys alarm 2>&1 | grep -A6 'app.opentodo' | grep -E 'when|RTC|app.opentodo' | head -20; true",
      );
      discLine("a1 alarm when lines", whenLines.trim().replace(/\s+/g, " ").slice(0, 600) || "none", log);

      // Lock: generated PIN, masked before use, the command output discarded, the exit status read.
      const newPin = generatePin();
      process.stdout.write(maskCommand(newPin));
      pin = newPin;
      discLine("a1 PIN set, exit status", (await shell(exitStatusOnly(`locksettings set-pin ${newPin}`))).trim(), log);
      await shell("input keyevent 26; true");
      await sleep(2000);
      await shell("input keyevent 26; true");

      // Wait past the fire time (the reminders are due at fireAt), then read the shelf and the lock screen.
      const waitMs = fireAt + 30_000 - Date.now();
      if (waitMs > 0) await sleep(waitMs);
      const shelf = await shell(`dumpsys notification --noredact 2>&1 | grep -A14 "app.opentodo" | head -160; true`);
      const shelfScrubbed = scrubSource(shelf, [newPin]);
      writeFileSync(join(DIR, "shelf.txt"), shelfScrubbed, "utf8");
      discLine("a1 shelf shows normal title", String(shelfScrubbed.includes(normal)), log);
      discLine("a1 shelf shows urgent title", String(shelfScrubbed.includes(urgent)), log);
      discLine("a1 shelf visibility lines", (shelfScrubbed.match(/visibility=\w+/g) ?? []).slice(0, 4).join(" "), log);
      const window = await shell("dumpsys window | grep -E 'isKeyguardShowing|mDreamingLockscreen' | head -2; true");
      discLine("a1 keyguard state", window.trim().replace(/\s+/g, " ").slice(0, 200), log);
      await shell(
        "uiautomator dump /data/local/tmp/a1-lock.xml >/dev/null 2>&1; cat /data/local/tmp/a1-lock.xml 2>/dev/null; true",
      )
        .then((xml) => {
          const scrubbed = scrubSource(xml, [newPin]);
          writeFileSync(join(DIR, "lock-screen.xml"), scrubbed, "utf8");
          discLine("a1 lock screen dump saved", String(scrubbed.length) + " bytes", log);
        })
        .catch(() => {
          discLine("a1 lock screen dump", "unavailable", log);
        });
    });
  });
});
