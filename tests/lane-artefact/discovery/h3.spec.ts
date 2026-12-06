import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { buildPdf } from "../../../src/fixtures/artefact-pdf.js";
import { placeBytes, removeFromDownloads } from "../../../src/mobile/artefact/files.js";
import { pngStats } from "../../../src/mobile/artefact/png-stats.js";
import { sentinelName } from "../../../src/mobile/artefact/sentinel.js";
import { adb, screenshot, shell } from "../../../src/oracles/adb.js";
import { D2 } from "./common.js";

const ACTIVITY_LINES = `dumpsys activity activities | grep -E "Task\\{|ActivityRecord\\{|mResumedActivity|topResumedActivity|mFocusedApp" | head -40`;

/**
 * Lane 2 discovery H3 (temporary): the recents thumbnail with no app lock (the OBSERVATION: the plan's recents protection is not at the pinned tag) and the
 * Quick Preview caller route (RACE-002): DocumentsUI as the caller, "Open with", Expand, Back and Recents sequences, with `dumpsys activity` after each step.
 */
describe("P3-AF lane 2 discovery h3 (recents, Quick Preview from a caller)", () => {
  it("records the recents card and the window flags with no app lock", async () => {
    const d = new D2("h3a");
    await d.probe("boot", async () => d.boot());
    await d.probe("window flags", async () => {
      const flags = await shell(
        `dumpsys window windows | grep -E "${d.app.appPackage}" -A12 | grep -i -E "flags|secure|Window #" | head -16`,
      );
      d.log(`window flags: ${flags.trim().replace(/\n/g, " | ")}`);
      d.json("window-flags", { text: flags.trim().split("\n") });
    });
    await d.probe("recents", async () => {
      await shell("input keyevent 187");
      await browser.pause(3500);
      const seen = await d.look("h3a-recents");
      d.log(`recents: package ${String(seen["pkg"])}; names ${(seen["names"] as string[]).join(" | ")}`);
      const png = await screenshot();
      writeFileSync(join(d.dir, "h3a-recents.png"), png);
      const stats = pngStats(png, { left: 0.1, top: 0.2, right: 0.9, bottom: 0.7 });
      d.json("recents-stats", {
        region: "0.1,0.2,0.9,0.7",
        nonBackground: stats.nonBackground,
        background: stats.background,
      });
      d.log(
        `recents card region non-background fraction ${stats.nonBackground.toFixed(4)} (background ${stats.background})`,
      );
      await shell("input keyevent 4");
    });
    d.save();
  });

  it("records Quick Preview opened from DocumentsUI", async () => {
    const d = new D2("h3b");
    await d.probe("boot", async () => d.boot());
    const name = sentinelName(d.prefix, "caller.pdf");
    await placeBytes(name, buildPdf());
    const stack = async (label: string): Promise<void> => {
      const text = await shell(ACTIVITY_LINES);
      writeFileSync(join(d.dir, `h3b-stack-${label}.txt`), text, "utf8");
      d.log(
        `stack ${label}: ${text
          .trim()
          .split("\n")
          .filter((l) => /Resumed|Focused|ActivityRecord/.test(l))
          .slice(0, 4)
          .join(" | ")
          .slice(0, 400)}`,
      );
    };
    await d.probe("open DocumentsUI", async () => {
      await shell("input keyevent 3");
      const started = await shell(
        "am start -a android.intent.action.VIEW -d content://com.android.externalstorage.documents/document/primary%3ADownload -t vnd.android.document/directory",
      );
      d.log(`am start: ${started.trim().replace(/\s+/g, " ").slice(0, 200)}`);
      await browser.pause(4000);
      const seen = await d.look("h3b-documentsui");
      d.log(`foreground ${String(seen["pkg"])}; names ${(seen["names"] as string[]).slice(0, 16).join(" | ")}`);
      await stack("documentsui");
    });
    await d.probe("open the file with the chooser", async () => {
      const found = await browser.$$(`android=new UiSelector().text("${name}")`);
      d.log(`the file in DocumentsUI: ${String(found.length)}`);
      if (found[0] === undefined) return;
      await browser.execute("mobile: longClickGesture", { elementId: found[0].elementId });
      await browser.pause(2000);
      const menu = await d.look("h3b-selected");
      d.log(`after a long press: ${(menu["names"] as string[]).slice(0, 18).join(" | ")}`);
      const more = (menu["names"] as string[]).find((n) => /^more options$/i.test(n));
      if (more !== undefined) {
        await d.tap(more);
        await browser.pause(1500);
        const overflow = await d.look("h3b-overflow");
        d.log(`overflow: ${(overflow["names"] as string[]).slice(0, 18).join(" | ")}`);
        const openWith = (overflow["names"] as string[]).find((n) => /open with/i.test(n));
        d.log(`Open with entry: ${openWith ?? "none"}`);
        if (openWith !== undefined) {
          await d.tap(openWith);
          await browser.pause(3000);
          const chooser = await d.look("h3b-chooser");
          d.log(
            `chooser: package ${String(chooser["pkg"])}; names ${(chooser["names"] as string[]).slice(0, 16).join(" | ")}`,
          );
          const app = (chooser["names"] as string[]).find((n) => /artefact/i.test(n));
          d.log(`Artefact in the chooser: ${app ?? "none"}`);
          if (app !== undefined) {
            await d.tap(app);
            await browser.pause(1500);
            for (const once of ["Just once", "JUST ONCE", "Once"]) if (await d.tap(once)) break;
          }
        }
      }
      await browser.pause(4500);
      const preview = await d.look("h3b-after-choose");
      d.log(
        `after choosing: package ${String(preview["pkg"])}; names ${(preview["names"] as string[]).slice(0, 16).join(" | ")}`,
      );
      await stack("after-choose");
    });
    await d.probe("expand, back, recents", async () => {
      const names = (await d.look("h3b-preview-names"))["names"] as string[];
      const expand = names.find((n) => /^(open|expand)$/i.test(n));
      d.log(`Expand-like control: ${expand ?? "none"}; names ${names.slice(0, 16).join(" | ")}`);
      if (expand !== undefined) {
        await d.tap(expand);
        await browser.pause(4000);
        const full = await d.look("h3b-after-expand");
        d.log(
          `after Expand: package ${String(full["pkg"])}; names ${(full["names"] as string[]).slice(0, 14).join(" | ")}`,
        );
        await stack("after-expand");
        await browser.back();
        await browser.pause(3000);
        const back = await d.look("h3b-after-back");
        d.log(`after Back: package ${String(back["pkg"])}`);
        await stack("after-back");
        await shell("input keyevent 187");
        await browser.pause(3000);
        const recents = await d.look("h3b-recents");
        d.log(`recents: ${(recents["names"] as string[]).join(" | ")}`);
        await stack("recents");
      }
    });
    await adb(["logcat", "-b", "all", "-c"]).catch(() => undefined);
    await removeFromDownloads(name).catch(() => undefined);
    d.save();
  });
});
