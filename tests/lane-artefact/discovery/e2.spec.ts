import { browser } from "@wdio/globals";
import { buildPdf } from "../../../src/fixtures/artefact-pdf.js";
import { DOWNLOAD_DIR, removeFromDownloads } from "../../../src/mobile/artefact/files.js";
import { snapshot } from "../../../src/mobile/artefact/mediastore.js";
import { largestInnerNode, parseBounds } from "../../../src/mobile/artefact/probe-nodes.js";
import { Timeline } from "../../../src/mobile/artefact/process-death.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { D2 } from "./common.js";

/** Second discovery E2 (temporary): the PDF editor (Add text, Done), the comment name prompt, a text box and rotation, Draw. */
describe("P3-AF discovery e2 (pdf editor, comment prompt, text box rotation, draw)", () => {
  it("records the PDF editor, the comment flow and the text box rotation", async () => {
    const d = new D2("e2");
    await d.probe("boot", async () => d.boot());
    const before = await snapshot(deviceSh);
    const timeline = new Timeline(deviceSh, [`${DOWNLOAD_DIR}/`, d.docs, d.created]);
    timeline.start();

    await d.probe("pdf edit pdf, add text, done", async () => {
      await d.resetToHome();
      const file = await d.open("edit.pdf", buildPdf());
      timeline.mark("opened");
      d.log(`Edit PDF: ${String(await d.tap("Edit PDF"))}`);
      await browser.pause(3000);
      await d.look("pdf-edit-bar");
      d.log(`Add text: ${String(await d.tap("Add text"))}`);
      await browser.pause(2000);
      await d.look("pdf-add-text");
      d.log(`page tap: ${await d.tapPage()}`);
      await browser.pause(2500);
      await d.look("pdf-after-page-tap");
      d.log(`typing: ${await d.typeInFirstField("p3af pdf text")}`);
      timeline.mark("typed");
      await browser.pause(2000);
      await d.look("pdf-typed");
      await d.state("typed, unsaved", file.path, before);
      d.log(`Done: ${String(await d.tap("Done"))}`);
      timeline.mark("Done");
      await browser.pause(4000);
      await d.look("pdf-after-done");
      await d.state("after Done", file.path, before);
      timeline.mark("leave (Back)");
      await browser.back();
      await browser.pause(4000);
      const left = await d.look("pdf-after-back");
      d.log(
        `after Back: ${(left["names"] as string[]).filter((n) => /save|discard|keep|unsaved|changes/i.test(n)).join(" | ") || "no save prompt"}`,
      );
      await d.state("after Back", file.path, before);
      await removeFromDownloads(file.name).catch(() => undefined);
    });

    await d.probe("pdf comment name prompt and a text comment", async () => {
      if (!d.hasBudget("comment")) return;
      await d.resetToHome();
      const file = await d.open("comment.pdf", buildPdf());
      d.log(`Comment: ${String(await d.tap("Comment"))}`);
      await browser.pause(2500);
      const prompt = await d.look("pdf-comment-prompt");
      d.log(`name prompt: ${(prompt["names"] as string[]).includes("Your name on comments") ? "shown" : "not shown"}`);
      d.log(`typing the name: ${await d.typeInFirstField("p3af")}`);
      d.log(`Save: ${String(await d.tap("Save"))}`);
      await browser.pause(2500);
      await d.look("pdf-comment-after-name");
      d.log(`Text comment: ${String(await d.tap("Text comment"))}`);
      await browser.pause(2000);
      d.log(`page tap: ${await d.tapPage()}`);
      await browser.pause(2500);
      await d.look("pdf-comment-text-field");
      d.log(`typing the comment: ${await d.typeInFirstField("p3af a comment")}`);
      await browser.pause(1500);
      await d.look("pdf-comment-typed");
      for (const control of ["Done", "Save", "Post", "Add"]) {
        if (await d.tap(control)) {
          d.log(`tapped ${control}`);
          break;
        }
      }
      await browser.pause(3000);
      await d.look("pdf-comment-after-confirm");
      await d.state("after comment", file.path, before);
      await removeFromDownloads(file.name).catch(() => undefined);
    });

    await d.probe("pdf text box and rotation (STATE-001)", async () => {
      if (!d.hasBudget("rotation")) return;
      await d.resetToHome();
      const file = await d.open("rotate.pdf", buildPdf());
      await d.tap("Fill & Sign");
      await browser.pause(2500);
      await d.look("pdf-fill-sign");
      d.log(`Add text: ${String(await d.tap("Add text"))}`);
      await browser.pause(1500);
      d.log(`page tap: ${await d.tapPage()}`);
      await browser.pause(2500);
      d.log(`typing: ${await d.typeInFirstField("p3af rotate")}`);
      await browser.pause(1500);
      await d.look("pdf-text-box-before-rotate");
      timeline.mark("rotate to landscape");
      await deviceSh("settings put system accelerometer_rotation 0; settings put system user_rotation 1");
      await browser.pause(4000);
      const rotated = await d.look("pdf-text-box-landscape");
      d.log(`landscape: fields ${String(rotated["fields"])}`);
      const xml = await browser.getPageSource();
      d.log(
        `landscape anchor: ${largestInnerNode(xml, 640 * 320)?.bounds ?? "none"} ${JSON.stringify(parseBounds("[0,0][0,0]"))}`,
      );
      await deviceSh("settings put system user_rotation 0; settings put system accelerometer_rotation 1");
      await browser.pause(3000);
      await d.look("pdf-text-box-back-to-portrait");
      await d.state("after rotation", file.path, before);
      await removeFromDownloads(file.name).catch(() => undefined);
    });

    await d.probe("pdf draw", async () => {
      if (!d.hasBudget("draw")) return;
      await d.resetToHome();
      const file = await d.open("draw.pdf", buildPdf());
      d.log(`Draw: ${String(await d.tap("Draw"))}`);
      await browser.pause(2500);
      await d.look("pdf-draw-tool");
      const anchor = largestInnerNode(await browser.getPageSource(), 320 * 640);
      const b = anchor === undefined ? undefined : parseBounds(anchor.bounds);
      if (b !== undefined) {
        await browser.execute("mobile: dragGesture", {
          startX: b.left + 40,
          startY: b.top + 80,
          endX: b.right - 40,
          endY: b.top + 140,
          speed: 400,
        });
        d.log(`stroke anchored to ${anchor?.bounds ?? ""} (deviation: no element-API form for drawing)`);
      }
      await browser.pause(2500);
      await d.look("pdf-draw-stroked");
      d.log(`Done: ${String(await d.tap("Done"))}`);
      timeline.mark("draw Done");
      await browser.pause(3500);
      await d.look("pdf-draw-after-done");
      await d.state("after draw", file.path, before);
      await removeFromDownloads(file.name).catch(() => undefined);
    });

    await timeline.stop();
    d.json("timeline", { samples: timeline.samples.length, marks: timeline.marks, changes: timeline.changes() });
    d.save();
  });
});
