import { browser } from "@wdio/globals";
import { buildPdf } from "../../../src/fixtures/artefact-pdf.js";
import { DOWNLOAD_DIR, placeBytes, removeFromDownloads } from "../../../src/mobile/artefact/files.js";
import { diffSnapshots, snapshot } from "../../../src/mobile/artefact/mediastore.js";
import { byDescription, byText } from "../../../src/mobile/artefact/nodes.js";
import { openThroughPicker } from "../../../src/mobile/artefact/open.js";
import { Timeline } from "../../../src/mobile/artefact/process-death.js";
import { editFields, largestInnerNode, parseBounds } from "../../../src/mobile/artefact/probe-nodes.js";
import { currentRunId, sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { Discovery } from "./common.js";

const tapByName = async (name: string): Promise<boolean> => {
  for (const selector of [byText(name), byDescription(name)]) {
    if (await browser.$(selector).isExisting()) {
      await browser.$(selector).click();
      return true;
    }
  }
  return false;
};

/**
 * Discovery D4 (temporary): the PDF viewer's tools and menus by name, one tool at a time, with the file timeline and
 * the MediaStore diff; a text box and its rotation (STATE-001); a stroke anchored to the largest inner node's bounds
 * (a recorded deviation: no element-API form for drawing); Save and Export entries; a double tap on the first
 * save-like control (RACE-001 candidate).
 */
describe("P3-AF discovery d4 (pdf tools, annotation, save/export)", () => {
  it("records", async () => {
    const d = new Discovery("d4");
    const prefix = sentinelPrefix(currentRunId(), "P3-AF-DISC");
    const name = sentinelName(prefix, "tools.pdf");
    const source = `${DOWNLOAD_DIR}/${name}`;
    const docs = `/data/data/${d.app.appPackage}/files/Documents/`;
    await d.probe("boot", async () => d.boot());
    const before = await snapshot(deviceSh);
    const timeline = new Timeline(deviceSh, [source, `${DOWNLOAD_DIR}/`, docs]);
    await d.probe("open", async () => {
      await placeBytes(name, buildPdf());
      timeline.start();
      await openThroughPicker(browser, d.app, d.common, name);
      await browser.pause(6000);
      d.json("viewer", await d.names());
      await d.snap("viewer");
    });
    for (const tool of [
      "Edit PDF",
      "Comment",
      "Highlight",
      "Draw",
      "Fill & Sign",
      "More tools",
      "More options",
      "Share",
      "Find in document",
    ]) {
      if (!d.hasBudget(tool)) break;
      await d.probe(`tool ${tool}`, async () => {
        timeline.mark(`tap ${tool}`);
        const tapped = await tapByName(tool);
        d.log(`${tool}: ${tapped ? "tapped" : "not on screen"}`);
        if (!tapped) return;
        await browser.pause(2500);
        const seen = await d.names();
        d.json(`tool-${tool.replace(/[^A-Za-z]+/g, "-")}`, {
          ...seen,
          editFields: editFields(await browser.getPageSource()).length,
        });
        await d.snap(`tool-${tool.replace(/[^A-Za-z]+/g, "-")}`);
        await browser.back();
        await browser.pause(1500);
      });
    }
    await d.probe("text box and rotation (Fill & Sign)", async () => {
      if (!(await tapByName("Fill & Sign"))) return;
      await browser.pause(2000);
      const names = await d.names();
      const textTool = names.clickable.find((n) => /text/i.test(n));
      d.log(`text tool candidate: ${textTool ?? "none"}`);
      if (textTool !== undefined) await tapByName(textTool);
      await browser.pause(1500);
      const xml = await browser.getPageSource();
      const anchor = largestInnerNode(xml, 320 * 640);
      const bounds = anchor === undefined ? undefined : parseBounds(anchor.bounds);
      d.log(
        `stroke/tap anchor: ${anchor?.bounds ?? "none"} (deviation: a gesture anchored to a found element's bounds)`,
      );
      if (bounds !== undefined) {
        const x = Math.round((bounds.left + bounds.right) / 2);
        const y = Math.round((bounds.top + bounds.bottom) / 2);
        await browser.execute("mobile: clickGesture", { x, y });
        await browser.pause(2000);
      }
      await d.snap("after-text-tap");
      const fields = editFields(await browser.getPageSource());
      d.log(`edit fields after the text tap: ${String(fields.length)}`);
      if (fields[0] !== undefined) {
        await browser.$("android.widget.EditText").setValue("p3af rotate");
        await d.snap("typed-before-rotate");
        timeline.mark("rotate");
        await deviceSh("settings put system accelerometer_rotation 0; settings put system user_rotation 1");
        await browser.pause(3000);
        await d.snap("rotated");
        d.json("after-rotate", {
          fields: editFields(await browser.getPageSource()).length,
          names: (await d.names()).names,
        });
        await deviceSh("settings put system user_rotation 0; settings put system accelerometer_rotation 1");
        await browser.pause(2000);
      }
    });
    await d.probe("stroke with Draw", async () => {
      if (!(await tapByName("Draw"))) return;
      await browser.pause(1500);
      const anchor = largestInnerNode(await browser.getPageSource(), 320 * 640);
      const b = anchor === undefined ? undefined : parseBounds(anchor.bounds);
      if (b === undefined) return;
      timeline.mark("stroke");
      await browser.execute("mobile: dragGesture", {
        startX: b.left + 40,
        startY: b.top + 60,
        endX: b.right - 40,
        endY: b.top + 120,
        speed: 400,
      });
      await browser.pause(2000);
      await d.snap("after-stroke");
      timeline.mark("leave tool (Back)");
      await browser.back();
      await browser.pause(3000);
      await d.snap("after-leave-tool");
      d.json("after-leave-tool", await d.names());
    });
    await d.probe("save and export entries", async () => {
      for (const menu of ["More options", "Share"]) {
        if (await tapByName(menu)) {
          await browser.pause(2000);
          const seen = await d.names();
          d.json(`menu-${menu.replace(/\s+/g, "-")}`, seen);
          const saveLike = seen.clickable.find((n) => /save|export|download|copy/i.test(n));
          d.log(`${menu}: save-like entry ${saveLike ?? "none"}`);
          if (saveLike !== undefined && menu === "More options") {
            timeline.mark(`double tap ${saveLike}`);
            const el = (await browser.$(byText(saveLike)).isExisting())
              ? browser.$(byText(saveLike))
              : browser.$(byDescription(saveLike));
            await Promise.all([el.click(), el.click().catch(() => undefined)]);
            await browser.pause(5000);
            await d.snap("after-double-click");
            d.json("after-double-click", await d.names());
          }
          await browser.back();
          await browser.pause(1500);
        }
      }
    });
    const samples = await timeline.stop();
    d.json("timeline", { sampleCount: samples.length, marks: timeline.marks, changes: timeline.changes() });
    d.json("mediastore-diff", diffSnapshots(before, await snapshot(deviceSh)));
    d.json("process", await d.processState());
    await d.probe("remove source", async () => removeFromDownloads(name));
  });
});
