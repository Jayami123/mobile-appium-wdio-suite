import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { screenshot, shell } from "../../../../src/oracles/adb.js";
import { diffFraction } from "../../../../src/mobile/opentodo/contrast.js";
import { closeKit, login, openApp, openKit, sleep, withCase, type Kit } from "../../../../src/mobile/opentodo/kit.js";
import { forceStop } from "../../../../src/mobile/opentodo/display.js";
import { OTX } from "../../../../src/mobile/opentodo/lane1-screens.js";
import { removeTasksTitled, sentinel } from "../../../../src/mobile/opentodo/sentinel.js";
import { waitReady } from "../../../../src/mobile/ready.js";
import { PKG } from "../../lane2/helpers.js";
import { DISC_DIR, discNote, discStop } from "./support.js";

/**
 * TEMPORARY discovery (remove before the PR is marked ready). OpenTodo lane 3, job p3-ot-l3-disc-b, probe d5 (LEAK-002).
 * No root needed. The plain account's sentinel task is open, the Recents key is sent as a key event (KEYCODE_APP_SWITCH, 187),
 * and the screen is captured with screencap. Blank-state baseline: the app is force-stopped and Recents is captured again, so
 * the two PNGs differ only by the app's own tile. The pixel difference is recorded; nothing is graded here (OCR of the title
 * is not in place). The encrypted account, locked, is STOPPED: its setup is PARTIAL (lane 2 enc.spec.ts).
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await shell("input keyevent 3; true");
  await closeKit(kit);
});

const sha = (b: Buffer): string => createHash("sha256").update(b).digest("hex");

describe("DISC d5 LEAK-002: Recents thumbnail", () => {
  it("plain account, unlocked: Recents with the task open, and the blank-state baseline", async () => {
    await withCase(kit, "P3-OT-LEAK-002", async (c) => {
      const title = sentinel(c.prefix, "recents");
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

      await shell("input keyevent 187; true");
      await sleep(2500);
      const withTask = await screenshot();
      mkdirSync(DISC_DIR, { recursive: true });
      writeFileSync(join(DISC_DIR, "d5-recents-task-open.png"), withTask);
      discNote(kit, "d5 recents with the task open, sha256", sha(withTask));

      await shell("input keyevent 3; true");
      await sleep(1000);
      await forceStop(PKG);
      await shell("input keyevent 187; true");
      await sleep(2500);
      const baseline = await screenshot();
      writeFileSync(join(DISC_DIR, "d5-recents-baseline.png"), baseline);
      discNote(kit, "d5 recents baseline (app stopped), sha256", sha(baseline));
      try {
        discNote(kit, "d5 fraction of pixels that differ from the baseline", String(diffFraction(withTask, baseline)));
        // Run 47750564095: 38.8% differ. A pixel fraction cannot say that the task TEXT is in the thumbnail (no OCR on this
        // image, and the baseline has other content). The LEAK-002 verdict is therefore PARTIAL until a text check exists.
        discNote(kit, "d5 verdict basis", "pixel fraction only: PARTIAL, the sentinel text is not isolated");
      } catch (error) {
        discNote(
          kit,
          "d5 pixel compare",
          `not possible: ${error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? "") : "unknown"}`,
        );
      }
      await shell("input keyevent 3; true");
    });
  });

  it("encrypted account, locked: stopped (lane 2 enc setup is PARTIAL)", () => {
    discStop(
      kit,
      "d5 encrypted account locked",
      "lane 2 P3-OT-MASVS-002 setup is PARTIAL (tests/lane-opentodo/lane2/partial/enc.spec.ts)",
    );
  });
});
