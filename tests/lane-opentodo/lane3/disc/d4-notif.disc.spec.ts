import { randomInt } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { shell, screenshot } from "../../../../src/oracles/adb.js";
import { closeKit, login, openApp, openKit, sleep, withCase, type Kit } from "../../../../src/mobile/opentodo/kit.js";
import { OTX } from "../../../../src/mobile/opentodo/lane1-screens.js";
import { removeTasksTitled, sentinel } from "../../../../src/mobile/opentodo/sentinel.js";
import { waitReady } from "../../../../src/mobile/ready.js";
import { PKG } from "../../lane2/helpers.js";
import { DISC_DIR, discNote, discStop } from "./support.js";

/**
 * TEMPORARY discovery (remove before the PR is marked ready). OpenTodo lane 3, job p3-ot-l3-disc-b, probe d4 (NOTIF-001).
 * Root (ot-root.sh). A device PIN is set with `locksettings set-pin` (generated per run, masked before its first use, never
 * printed; cleared in the case cleanup and again in the suite's after hook). The plain account's sentinel task is seeded
 * through REST. The reminder itself has NO proven selector in lane code (no reminder screen or menu was dumped), so the probe
 * STOPS at the reminder with a labelled note, after recording what the notification shelf holds with the phone locked.
 * The encrypted account is STOPPED: its setup is PARTIAL (lane 2 enc.spec.ts), so no encrypted lock screen exists to read.
 * The lock-screen screenshot is taken only when the PIN screen is not a password field (it is a keyguard with no text input
 * typed into it; no PIN is ever entered by the probe).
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
  // `locksettings clear --old <pin>` removes the PIN. Its output (never the PIN) goes to the notes.
  const out = await shell(`locksettings clear --old ${pin} 2>&1; true`);
  discNote(kit, "d4 PIN cleared", out.trim().split(/\r?\n/)[0] ?? "no output");
  pin = undefined;
  await shell("input keyevent 224; true");
}

function maskAndSetPin(): string {
  const generated = String(1000 + randomInt(8999));
  process.stdout.write(`::add-mask::${generated}\n`);
  return generated;
}

describe("DISC d4 NOTIF-001: reminders on a locked phone", () => {
  it("plain account: PIN, sentinel task, lock, notification shelf", async () => {
    await withCase(kit, "P3-OT-NOTIF-001", async (c) => {
      const title = sentinel(c.prefix, "plain");
      const owner = await login(kit, "owner");
      c.cleanup.add("remove the sentinel row", async () => {
        await removeTasksTitled(owner, title);
      });
      await owner.createTask({ title });
      await openApp(browser, kit, "owner");
      await waitReady(browser, async () => (await browser.$(OTX.task(title)).isDisplayed()) || undefined, {
        what: "sentinel row on the phone",
        timeoutMs: 120_000,
      });

      pin = maskAndSetPin();
      const set = await shell(`locksettings set-pin ${pin} 2>&1; true`);
      discNote(kit, "d4 set-pin output (first line)", set.trim().split(/\r?\n/)[0] ?? "no output");
      discNote(
        kit,
        "d4 PIN set (value not recorded)",
        String(set.toLowerCase().includes("success") || set.trim() === ""),
      );

      discStop(
        kit,
        "d4 plain reminder (normal and urgent)",
        "no reminder screen or menu is dumped in lane code; the UI path to a reminder is not proven",
      );

      await shell("input keyevent 26; true");
      await sleep(3000);
      await shell("input keyevent 26; true");
      await sleep(3000);
      const window = await shell(
        "dumpsys window | grep -E 'isKeyguardShowing|mDreamingLockscreen|mKeyguardShowing' | head -5; true",
      );
      discNote(kit, "d4 keyguard state (window dump, first lines)", window.trim().replace(/\s+/g, " ").slice(0, 300));
      const shelf = await shell(`dumpsys notification --noredact 2>&1 | grep -n "${PKG}" | head -20; true`);
      discNote(
        kit,
        `d4 notification shelf lines for the package (no secret: sentinel only)`,
        String(
          shelf
            .trim()
            .split(/\r?\n/)
            .filter((l) => l.length > 0).length,
        ),
      );
      mkdirSync(DISC_DIR, { recursive: true });
      writeFileSync(join(DISC_DIR, "d4-notification-shelf.txt"), shelf, "utf8");
      try {
        writeFileSync(join(DISC_DIR, "d4-lock-screen.png"), await screenshot());
      } catch {
        discNote(kit, "d4 lock-screen screenshot", "unavailable");
      }
    });
  });

  it("encrypted account: stopped (lane 2 enc setup is PARTIAL, no encrypted lock screen exists to read)", () => {
    discStop(
      kit,
      "d4 encrypted account",
      "lane 2 P3-OT-MASVS-002 setup is PARTIAL (tests/lane-opentodo/lane2/partial/enc.spec.ts)",
    );
  });
});
