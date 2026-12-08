import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { diffFraction } from "../../../src/mobile/opentodo/contrast.js";
import { closeKit, login, openApp, openKit, sleep, withCase, type Kit } from "../../../src/mobile/opentodo/kit.js";
import { forceStop } from "../../../src/mobile/opentodo/display.js";
import { OTX } from "../../../src/mobile/opentodo/lane1-screens.js";
import { removeTasksTitled, sentinel } from "../../../src/mobile/opentodo/sentinel.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { screenshot, shell } from "../../../src/oracles/adb.js";

/**
 * P3-OT-LEAK-002 (case list section 6): the Recents thumbnail shows the task text. Characterisation, the UNLOCKED account:
 * record only (case list: "Characterisation first: the shell sets no FLAG_SECURE, so the thumbnail is expected to show the
 * task"). The locked encrypted account (pass rule: sentinel absent from the thumbnail) is blocked on the encrypted setup and
 * is not run here.
 * Three captures (screencap -p, the same screen size):
 *   before    the task view's list with the sentinel row, just before Recents
 *   recents   the Recents screen with the app showing the sentinel task
 *   blank     the Recents screen with the sentinel removed and the app opened on the empty list (the blank-state baseline)
 * Measures recorded: the fraction of pixels that differ between recents and before, recents and blank, before and blank (the
 * same tolerance as the other probes); the sizes must match. Text: `tesseract` is used only if it is on the runner (checked, never
 * installed); the OCR result is recorded, not asserted. What is NOT proven: that the thumbnail is the Recents card's region
 * (no region is measured), and whether the sentinel text is legible on it (no OCR here unless tesseract is present).
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

const DIR = join(process.cwd(), "artifacts", "opentodo", "leak-002");

function tesseractText(png: Buffer): string | undefined {
  try {
    execFileSync("which", ["tesseract"], { stdio: "ignore" });
  } catch {
    return undefined;
  }
  return execFileSync("tesseract", ["stdin", "stdout"], { input: png, encoding: "utf8", timeout: 60_000 });
}

describe("P3-OT-LEAK-002 Recents thumbnail, unlocked account (characterisation)", () => {
  it("records the before, Recents and blank captures and their similarity", async () => {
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

      const ocr = tesseractText(recents);
      const sameSize = (() => {
        try {
          diffFraction(recents, before);
          diffFraction(recents, blank);
          return true;
        } catch {
          return false;
        }
      })();
      const measures = {
        sameSize,
        recentsVsBefore: sameSize ? diffFraction(recents, before) : undefined,
        recentsVsBlank: sameSize ? diffFraction(recents, blank) : undefined,
        beforeVsBlank: sameSize ? diffFraction(before, blank) : undefined,
        tesseract: ocr === undefined ? "not on the runner" : "present",
      };
      writeFileSync(
        join(DIR, "measures.json"),
        `${JSON.stringify({ ...measures, ocrContainsSentinel: ocr === undefined ? "not run" : ocr.includes(title) }, null, 2)}\n`,
        "utf8",
      );
      kit.run.log(`LEAK-002 measures (characterisation, recorded): ${JSON.stringify(measures)}`);
      // Characterisation: the captures must exist and be comparable; nothing about the content is asserted here.
      if (!sameSize)
        throw new Error("HARNESS ERROR: the Recents and baseline captures have different sizes; no characterisation");
    });
  });
});
