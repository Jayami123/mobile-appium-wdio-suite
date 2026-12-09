import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { closeKit, login, openApp, openKit, sleep, withCase, type Kit } from "../../../src/mobile/opentodo/kit.js";
import { forceStop } from "../../../src/mobile/opentodo/display.js";
import { OTX } from "../../../src/mobile/opentodo/lane1-screens.js";
import { removeTasksTitled, sentinel } from "../../../src/mobile/opentodo/sentinel.js";
import { cardBounds, judge, scaledDistance } from "../../../src/mobile/opentodo/thumbnail.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { screenshot, shell } from "../../../src/oracles/adb.js";

/**
 * P3-OT-LEAK-002 (case list section 6): does the Recents thumbnail show the task text? Characterisation, the UNLOCKED account
 * (the shell sets no FLAG_SECURE; the source shows the app's window is not protected). The locked encrypted account is blocked
 * on the encrypted setup and is not run here.
 * Captures (screencap -p, full screen):
 *   before    the task list with the sentinel row, just before Recents
 *   recents   the Recents screen with the app showing the sentinel task; its page source is saved too
 *   blank     the app started again on its empty list (the sentinel removed by REST), shown in Recents
 *   control   the Settings screen, an unrelated screen, shown full screen
 * The card region is the Recents page source's node for the task card (bounds read from the dump; no region is guessed).
 * Each full screen is scaled to that card box and compared with the card crop (mean RGB difference). The verdict is valid only
 * when the control is farther from the card than the closer of before and blank (method discriminates); otherwise the run
 * stops with HARNESS ERROR. Recorded: the three distances, the closer reference, the card box, and whether tesseract was on
 * the runner (the OCR result is recorded, not asserted). This is one observation: a product claim needs a second run.
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

const DIR = join(process.cwd(), "artifacts", "opentodo", "leak-002");

/**
 * The app's card thumbnail on the Recents page source. Evidence: run 48118177463, leak002/recents.xml, the launcher's
 * `com.android.launcher3:id/snapshot` view at [178,92][320,468] inside the FrameLayout with content-desc "OpenTodo"
 * [178,28][320,468]. The snapshot (not the card frame) is the picture of the app's screen.
 */
const CARD_PATTERN = /resource-id="com\.android\.launcher3:id\/snapshot"/;

function tesseractText(png: Buffer): string | undefined {
  try {
    execFileSync("which", ["tesseract"], { stdio: "ignore" });
  } catch {
    return undefined;
  }
  return execFileSync("tesseract", ["stdin", "stdout"], { input: png, encoding: "utf8", timeout: 60_000 });
}

describe("P3-OT-LEAK-002 Recents thumbnail, unlocked account (characterisation)", () => {
  it("compares the Recents card with the before, blank and settings captures", async () => {
    await withCase(kit, "P3-OT-LEAK-002", async (c) => {
      mkdirSync(DIR, { recursive: true });
      const title = sentinel(c.prefix, "recents");
      const owner = await login(kit, "owner");
      c.cleanup.add("remove the sentinel row", async () => {
        await removeTasksTitled(await login(kit, "owner"), title);
      });
      await owner.createTask({ title });
      await openApp(browser, kit, "owner");
      await waitReady(browser, async () => (await browser.$(OTX.textContains(title)).isDisplayed()) || undefined, {
        what: "the sentinel row on the phone",
        timeoutMs: 120_000,
      });
      await sleep(1500);
      const before = await screenshot();
      writeFileSync(join(DIR, "before.png"), before);

      await shell("input keyevent 187"); // APP_SWITCH: Recents
      await sleep(2500);
      const recents = await screenshot();
      writeFileSync(join(DIR, "recents.png"), recents);
      const recentsSource = await browser.getPageSource();
      writeFileSync(join(DIR, "recents.xml"), recentsSource, "utf8");
      await shell("input keyevent 3"); // HOME
      await sleep(1000);

      // Blank baseline: the sentinel is removed (signed in, REST), the app is started again on its empty list.
      await removeTasksTitled(await login(kit, "owner"), title);
      await forceStop("app.opentodo");
      await shell("am start -n app.opentodo/.MainActivity 2>&1; true");
      await sleep(8000);
      await shell("input keyevent 187");
      await sleep(2500);
      const blank = await screenshot();
      writeFileSync(join(DIR, "blank.png"), blank);
      await shell("input keyevent 3");

      // Control: the Settings screen, an unrelated full screen.
      await shell("am start -a android.settings.SETTINGS 2>&1; true");
      await sleep(3000);
      const control = await screenshot();
      writeFileSync(join(DIR, "control-settings.png"), control);
      await shell("input keyevent 3");

      const card = cardBounds(recentsSource, CARD_PATTERN);
      const ocr = tesseractText(recents);
      if (card === undefined)
        throw new Error(
          `HARNESS ERROR: no Recents card node matched ${String(CARD_PATTERN)} in the page source (saved as recents.xml); no comparison`,
        );
      const distances = {
        before: scaledDistance(recents, card, before),
        blank: scaledDistance(recents, card, blank),
        control: scaledDistance(recents, card, control),
      };
      const judged = judge(distances);
      const measures = {
        card,
        distances,
        closer: judged.closer,
        discriminates: judged.discriminates,
        flagSecureControl:
          "none on the image: the control is the Settings screen (an unrelated screen, not FLAG_SECURE)",
        tesseract: ocr === undefined ? "not on the runner" : "present",
        ocrContainsSentinel: ocr === undefined ? "not run" : ocr.includes(title),
      };
      writeFileSync(join(DIR, "measures.json"), `${JSON.stringify(measures, null, 2)}\n`, "utf8");
      kit.run.log(`LEAK-002 card comparison (characterisation, recorded): ${JSON.stringify(measures)}`);
      if (!judged.discriminates)
        throw new Error(
          "HARNESS ERROR: method not discriminating: the control screen is not farther from the card than the closer reference",
        );
    });
  });
});
