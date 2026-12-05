import { browser } from "@wdio/globals";
import { buildDocx } from "../../../src/fixtures/artefact-ooxml.js";
import { buildDocxBomb, buildManyPagesPdf } from "../../../src/fixtures/artefact-hostile.js";
import { DOWNLOAD_DIR, placeBytes, removeFromDownloads } from "../../../src/mobile/artefact/files.js";
import { diffSnapshots, snapshot } from "../../../src/mobile/artefact/mediastore.js";
import { openThroughPicker, relaunchWithoutClearing } from "../../../src/mobile/artefact/open.js";
import { Timeline } from "../../../src/mobile/artefact/process-death.js";
import { editFields, firstNameMatching } from "../../../src/mobile/artefact/probe-nodes.js";
import { byDescription, byText } from "../../../src/mobile/artefact/nodes.js";
import { currentRunId, sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { shell } from "../../../src/oracles/adb.js";
import { Discovery } from "./common.js";

/**
 * Discovery D3 (temporary): the editor and write-back questions of D5 for a DOCX, with the file timeline sampled about
 * every 100 ms around leave, the Home key, relaunch and force-stop; then the big-file behaviour of FILE-002 (a docx
 * bomb and a many-page PDF), observed for time and process state only.
 */
describe("P3-AF discovery d3 (docx editor, write-back timeline, big files)", () => {
  it("records the edit flow", async () => {
    const d = new Discovery("d3");
    const prefix = sentinelPrefix(currentRunId(), "P3-AF-DISC");
    const name = sentinelName(prefix, "edit.docx");
    const source = `${DOWNLOAD_DIR}/${name}`;
    const docs = `/data/data/${d.app.appPackage}/files/Documents/`;
    const created = `/data/data/${d.app.appPackage}/files/Created/`;
    await d.probe("boot", async () => d.boot());
    const before = await snapshot(deviceSh);
    const timeline = new Timeline(deviceSh, [source, `${DOWNLOAD_DIR}/`, docs, created]);
    await d.probe("edit flow", async () => {
      await placeBytes(name, buildDocx());
      timeline.start();
      timeline.mark("placed");
      await openThroughPicker(browser, d.app, d.common, name);
      timeline.mark("opened");
      await browser.pause(6000);
      const viewer = await d.names();
      d.json("docx-viewer", viewer);
      await d.snap("docx-viewer");
      const editName = firstNameMatching(viewer.clickable, /^edit/i);
      d.log(`edit control candidate: ${editName ?? "none"}`);
      if (editName !== undefined) {
        const el = (await browser.$(byText(editName)).isExisting())
          ? browser.$(byText(editName))
          : browser.$(byDescription(editName));
        await el.click();
        timeline.mark(`clicked ${editName}`);
        await browser.pause(4000);
        await d.snap("after-edit-click");
        d.json("after-edit-click", await d.names());
      }
      const xml = await browser.getPageSource();
      const fields = editFields(xml);
      d.log(`edit fields on screen: ${String(fields.length)}`);
      if (fields[0] !== undefined) {
        const field = fields[0];
        const sel = field.text !== "" ? byText(field.text) : "android.widget.EditText";
        await browser.$(sel).setValue("p3af discovery edit");
        timeline.mark("typed");
        await browser.pause(2000);
        await d.snap("typed");
      }
      timeline.mark("leave (Back)");
      await browser.back();
      await browser.pause(4000);
      await d.snap("after-back");
      const afterBack = await d.names();
      d.json("after-back", afterBack);
      const saveName = firstNameMatching(afterBack.clickable, /^(save|keep|apply|done)/i);
      d.log(`save-like control after Back: ${saveName ?? "none"}`);
      timeline.mark("settled after Back");
      await browser.pause(5000);
      timeline.mark("Home key");
      await shell("input keyevent 3");
      await browser.pause(4000);
      timeline.mark("relaunch");
      await relaunchWithoutClearing(browser, d.app, d.log);
      await browser.pause(3000);
      await d.snap("after-relaunch");
      timeline.mark("force-stop");
      await shell(`am force-stop ${d.app.appPackage}`);
      await browser.pause(3000);
    });
    const samples = await timeline.stop();
    const after = await snapshot(deviceSh);
    d.json("timeline", {
      intervalMsTarget: 100,
      sampleCount: samples.length,
      firstT: samples[0]?.t,
      lastT: samples.at(-1)?.t,
      marks: timeline.marks,
      changes: timeline.changes(),
    });
    d.json("mediastore-diff", diffSnapshots(before, after));
    d.json("process", await d.processState());
    await d.probe("remove source", async () => removeFromDownloads(name));
  });

  it("records the big files (FILE-002 inputs): time to the first stable screen, process state", async () => {
    const d = new Discovery("d3b", 600);
    const prefix = sentinelPrefix(currentRunId(), "P3-AF-DISC");
    const cases = [
      {
        label: "docx-bomb-64MiB",
        name: sentinelName(prefix, "bomb.docx"),
        bytes: () => buildDocxBomb(64 * 1024 * 1024),
      },
      { label: "pdf-5000-pages", name: sentinelName(prefix, "pages.pdf"), bytes: () => buildManyPagesPdf(5000) },
    ];
    await d.probe("boot", async () => d.boot());
    const out: Record<string, unknown>[] = [];
    for (const c of cases) {
      if (!d.hasBudget(c.label)) break;
      const record: Record<string, unknown> = { label: c.label };
      await d.probe(c.label, async () => {
        const bytes = c.bytes();
        record["bytes"] = bytes.length;
        await placeBytes(c.name, bytes);
        const t0 = Date.now();
        await openThroughPicker(browser, d.app, d.common, c.name);
        const samples: { ms: number; names: string[] }[] = [];
        for (let i = 0; i < 10; i++) {
          await browser.pause(2000);
          try {
            samples.push({ ms: Date.now() - t0, names: (await d.names()).names.slice(0, 14) });
          } catch (error) {
            samples.push({
              ms: Date.now() - t0,
              names: [`unreadable: ${error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? "") : ""}`],
            });
          }
        }
        record["samples"] = samples;
        await d.snap(c.label);
        record["process"] = await d.processState();
      });
      out.push(record);
      await d.probe(`cleanup ${c.label}`, async () => removeFromDownloads(c.name));
      await d.probe("reset to home", async () => d.resetToHome());
    }
    d.json("big-files", out);
  });
});
