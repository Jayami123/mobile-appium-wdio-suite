import { browser } from "@wdio/globals";
import { buildDocx, docxHasText } from "../../../src/fixtures/artefact-ooxml.js";
import { checkPdf } from "../../../src/fixtures/artefact-pdf-check.js";
import { checkZip } from "../../../src/fixtures/artefact-zip.js";
import { DOWNLOAD_DIR, pullBytes, removeFromDownloads } from "../../../src/mobile/artefact/files.js";
import { snapshot } from "../../../src/mobile/artefact/mediastore.js";
import { Timeline } from "../../../src/mobile/artefact/process-death.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { shell } from "../../../src/oracles/adb.js";
import { relaunchWithoutClearing } from "../../../src/mobile/artefact/open.js";
import { D2 } from "./common.js";

const CONFIRM = /^(save|export|ok|create|download|done|confirm|apply)$/i;

/** Second discovery E1 (temporary): the DOCX viewer's entries and the DOCX edit flow, with the write-back state. */
describe("P3-AF discovery e1 (docx entries, edit, save as, export)", () => {
  it("records each entry of the DOCX viewer, and what Save as and Export as PDF write", async () => {
    const d = new D2("e1a");
    await d.probe("boot", async () => d.boot());
    const before = await snapshot(deviceSh);
    for (const entry of ["Edit PDF", "Save as", "Export as PDF", "Print", "More options"]) {
      if (!d.hasBudget(entry)) break;
      await d.probe(`docx entry ${entry}`, async () => {
        await d.resetToHome();
        const file = await d.open(
          `entry-${entry.replace(/\W+/g, "-").toLowerCase()}.docx`,
          buildDocx(["ARTEFACT LANE ONE"]),
        );
        await d.look(`docx-viewer-before-${entry}`);
        const tapped = await d.tap(entry);
        d.log(`${entry}: ${tapped ? "tapped" : "not on screen"}`);
        if (!tapped) return;
        await browser.pause(3000);
        const seen = await d.look(`docx-after-${entry}`);
        const names = seen["names"] as string[];
        const confirm = names.find((n) => CONFIRM.test(n) && n !== entry);
        d.log(`${entry}: confirm candidate ${confirm ?? "none"}; fields ${String(seen["fields"])}`);
        if (confirm !== undefined && /save|export/i.test(entry)) {
          await d.tap(confirm);
          await browser.pause(6000);
          await d.look(`docx-after-${entry}-confirm`);
        }
        await d.state(`after ${entry}`, file.path, before);
        await removeFromDownloads(file.name).catch(() => undefined);
      });
    }
    // Any new file in Downloads that the app made: validate its type on the host (names, validity only).
    await d.probe("validate new downloads", async () => {
      const rows = (await shell(`ls -1A ${DOWNLOAD_DIR}; echo`)).split("\n").map((l) => l.trim());
      const verdicts: Record<string, unknown> = {};
      for (const name of rows.filter((n) => /\.(docx|pdf)$/i.test(n) && !n.startsWith("p3af-"))) {
        try {
          const bytes = await pullBytes(`${DOWNLOAD_DIR}/${name}`);
          verdicts[name] = {
            bytes: bytes.length,
            zip: checkZip(bytes).valid,
            pdf: checkPdf(bytes).valid,
            text: docxHasText(bytes, "ARTEFACT LANE ONE"),
          };
        } catch (error) {
          verdicts[name] = { error: error instanceof Error ? error.message : "error" };
        }
      }
      d.json("new-downloads", { listing: rows, verdicts });
    });
    d.save();
  });

  it("records the DOCX edit flow with the file timeline", async () => {
    const d = new D2("e1b");
    await d.probe("boot", async () => d.boot());
    const before = await snapshot(deviceSh);
    const timeline = new Timeline(deviceSh, [`${DOWNLOAD_DIR}/`, d.docs, d.created]);
    await d.probe("docx edit", async () => {
      const file = await d.open("edit.docx", buildDocx(["ARTEFACT LANE ONE"]));
      timeline.start();
      timeline.mark("opened");
      await d.look("docx-opened");
      const entered = await d.tap("Edit PDF");
      d.log(`Edit PDF on a DOCX: ${entered ? "tapped" : "not on screen"}`);
      await browser.pause(3000);
      const edit = await d.look("docx-edit-mode");
      timeline.mark("edit mode");
      for (const control of ["Add text", "Edit text", "Text", "Edit"]) {
        if ((edit["names"] as string[]).includes(control)) {
          d.log(`edit-mode control: ${control} -> ${String(await d.tap(control))}`);
          await browser.pause(2000);
          d.log(`page tap: ${await d.tapPage()}`);
          await browser.pause(2000);
          await d.look(`docx-after-${control}`);
          break;
        }
      }
      d.log(`typing: ${await d.typeInFirstField("p3af edited text")}`);
      timeline.mark("typed");
      await browser.pause(2000);
      await d.look("docx-typed");
      await d.state("typed, unsaved", file.path, before);
      for (const control of ["Done", "Save", "Apply"]) {
        if (await d.tap(control)) {
          d.log(`tapped ${control}`);
          timeline.mark(`tap ${control}`);
          await browser.pause(4000);
          await d.look(`docx-after-${control}`);
          break;
        }
      }
      await d.state("after Done", file.path, before);
      timeline.mark("leave (Back)");
      await browser.back();
      await browser.pause(4000);
      const left = await d.look("docx-after-back");
      d.log(
        `after Back: ${(left["names"] as string[]).filter((n) => /save|discard|keep|unsaved|changes/i.test(n)).join(" | ") || "no save prompt"}`,
      );
      await d.state("after Back", file.path, before);
      timeline.mark("Home key");
      await shell("input keyevent 3");
      await browser.pause(4000);
      await d.state("after Home", file.path, before);
      timeline.mark("relaunch");
      await relaunchWithoutClearing(browser, d.app, d.log);
      await browser.pause(3000);
      await d.look("docx-after-relaunch");
      timeline.mark("force-stop");
      await shell(`am force-stop ${d.app.appPackage}`);
      await browser.pause(2000);
      await d.state("after force-stop", file.path, before);
      await removeFromDownloads(file.name).catch(() => undefined);
    });
    await timeline.stop();
    d.json("timeline", { samples: timeline.samples.length, marks: timeline.marks, changes: timeline.changes() });
    d.save();
  });
});
