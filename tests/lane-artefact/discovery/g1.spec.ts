import { browser } from "@wdio/globals";
import { buildDocx, docxHasText } from "../../../src/fixtures/artefact-ooxml.js";
import { checkPdf } from "../../../src/fixtures/artefact-pdf-check.js";
import { checkZip } from "../../../src/fixtures/artefact-zip.js";
import { DOWNLOAD_DIR, pullBytes } from "../../../src/mobile/artefact/files.js";
import { snapshot } from "../../../src/mobile/artefact/mediastore.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { shell } from "../../../src/oracles/adb.js";
import { D2 } from "./common.js";

const ROWS = [
  "PDF (.PDF)",
  "Word document (.DOCX)",
  "OpenDocument text (.ODT)",
  "Rich text (.RTF)",
  "Web page (.HTML)",
  "Markdown (.MD)",
  "Plain text (.TXT)",
];

/** Third discovery G1 (temporary): typing in the DOCX editor, and what each Save as row writes (name, size, validity, text). */
describe("P3-AF discovery g1 (docx typing, Save as rows)", () => {
  it("records typing into the DOCX editor and the Save as output", async () => {
    const d = new D2("g1a");
    await d.probe("boot", async () => d.boot());
    const before = await snapshot(deviceSh);
    await d.probe("docx typing", async () => {
      const file = await d.open("typing.docx", buildDocx(["ARTEFACT LANE ONE"]));
      d.log(`Edit PDF: ${String(await d.tap("Edit PDF"))}`);
      await browser.pause(3000);
      await d.look("typing-edit-mode");
      d.log(`page tap: ${await d.tapPage()}`);
      await browser.pause(2500);
      const tapped = await d.look("typing-after-page-tap");
      d.log(`after the page tap: edit fields ${String(tapped["fields"])}`);
      const attempts: [string, () => Promise<void>][] = [
        ["A browser.keys", async () => browser.keys("p3afkeys".split(""))],
        [
          "B mobile: type",
          async () => {
            await browser.execute("mobile: type", { text: "p3aftype" });
          },
        ],
        [
          "C adb input text",
          async () => {
            await shell("input text p3afinput");
          },
        ],
      ];
      for (const [label, run] of attempts) {
        try {
          await run();
          await browser.pause(1500);
          const seen = await d.look(`typing-${label.split(" ")[0]?.toLowerCase() ?? "x"}`);
          const hit = (seen["names"] as string[]).filter((n) => /p3af(keys|type|input)/.test(n));
          d.log(
            `typing ${label}: ${hit.length > 0 ? `text on screen: ${hit.join(" | ")}` : "no typed text in the page source"}; fields ${String(seen["fields"])}`,
          );
        } catch (error) {
          d.log(`typing ${label}: ERROR ${error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? "") : ""}`);
        }
      }
      d.log(`Done: ${String(await d.tap("Done"))}`);
      await browser.pause(3000);
      await d.look("typing-after-done");
      d.log(`Save as: ${String(await d.tap("Save as"))}`);
      await browser.pause(2500);
      d.log(`row DOCX: ${String(await d.tap("Word document (.DOCX)"))}`);
      await browser.pause(7000);
      await d.look("typing-after-save-docx");
      await d.state("after Save as DOCX of the typed document", file.path, before);
    });
    await d.probe("new files and their text", async () => {
      const names = (await shell(`ls -1A ${DOWNLOAD_DIR}; echo`))
        .split("\n")
        .map((l) => l.trim())
        .filter((n) => n !== "" && n.startsWith("p3af-") && !n.endsWith("typing.docx"));
      const out: Record<string, unknown> = {};
      for (const name of names) {
        const bytes = await pullBytes(`${DOWNLOAD_DIR}/${name}`);
        out[name] = {
          bytes: bytes.length,
          zip: checkZip(bytes).valid,
          pdf: checkPdf(bytes).valid,
          hasOriginal: docxHasText(bytes, "ARTEFACT LANE ONE"),
          hasKeys: docxHasText(bytes, "p3afkeys"),
          hasType: docxHasText(bytes, "p3aftype"),
          hasInput: docxHasText(bytes, "p3afinput"),
        };
      }
      d.json("typing-outputs", out);
    });
    d.save();
  });

  it("records what each Save as row writes", async () => {
    const d = new D2("g1b");
    await d.probe("boot", async () => d.boot());
    const before = await snapshot(deviceSh);
    let n = 0;
    for (const row of ROWS) {
      n++;
      if (!d.hasBudget(row)) break;
      await d.probe(`Save as ${row}`, async () => {
        await d.resetToHome();
        const file = await d.open(`row${String(n)}.docx`, buildDocx(["ARTEFACT LANE ONE"]));
        const listBefore = (await shell(`ls -1A ${DOWNLOAD_DIR}; echo`)).split("\n").map((l) => l.trim());
        d.log(`Save as: ${String(await d.tap("Save as"))}`);
        await browser.pause(2000);
        d.log(`row ${row}: ${String(await d.tap(row))}`);
        await browser.pause(6000);
        const seen = await d.look(`save-as-row-${String(n)}`);
        d.log(
          `after ${row}: ${(seen["names"] as string[]).filter((x) => /saved|error|can.t|fail|download/i.test(x)).join(" | ") || "no confirmation text"}`,
        );
        const listAfter = (await shell(`ls -1A ${DOWNLOAD_DIR}; echo`)).split("\n").map((l) => l.trim());
        const fresh = listAfter.filter((x) => x !== "" && !listBefore.includes(x));
        const info: Record<string, unknown> = {};
        for (const name of fresh) {
          const bytes = await pullBytes(`${DOWNLOAD_DIR}/${name}`).catch(() => Buffer.alloc(0));
          info[name] = {
            bytes: bytes.length,
            magic: bytes.subarray(0, 4).toString("hex"),
            zip: checkZip(bytes).valid,
            pdf: checkPdf(bytes).valid,
            text: docxHasText(bytes, "ARTEFACT LANE ONE"),
          };
        }
        d.records.push({ saveAsRow: row, newFiles: info });
        d.log(`new files for ${row}: ${fresh.join(" | ") || "none"}`);
        await d.state(`after ${row}`, file.path, before);
      });
    }
    d.save();
  });
});
