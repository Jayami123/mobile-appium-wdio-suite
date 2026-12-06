import { browser } from "@wdio/globals";
import { checkPdf } from "../../../src/fixtures/artefact-pdf-check.js";
import { buildPdf } from "../../../src/fixtures/artefact-pdf.js";
import { deviceSha256, placeBytes, pullBytes, DOWNLOAD_DIR } from "../../../src/mobile/artefact/files.js";
import { snapshot } from "../../../src/mobile/artefact/mediastore.js";
import { byText } from "../../../src/mobile/artefact/nodes.js";
import { waitForeground } from "../../../src/mobile/artefact/open.js";
import { DOCUMENTS_UI, AF } from "../../../src/mobile/artefact/screens.js";
import { sentinelName } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { tapOn } from "../../../src/mobile/typing.js";
import { shell } from "../../../src/oracles/adb.js";
import { D2 } from "./common.js";

/** Third discovery G2 (temporary): what Save a copy does, and whether a file picked through the Downloads root is writable. */
describe("P3-AF discovery g2 (Save a copy, writable picked file)", () => {
  it("records Save a copy", async () => {
    const d = new D2("g2a");
    await d.probe("boot", async () => d.boot());
    const before = await snapshot(deviceSh);
    await d.probe("save a copy", async () => {
      const file = await d.open("copy.pdf", buildPdf());
      d.log(`Edit PDF: ${String(await d.tap("Edit PDF"))}`);
      await browser.pause(2500);
      d.log(`Add text: ${String(await d.tap("Add text"))}`);
      await browser.pause(1500);
      d.log(`page tap: ${await d.tapPage()}`);
      await browser.pause(2500);
      d.log(`typing: ${await d.typeInFirstField("p3af copy text")}`);
      d.log(`Done: ${String(await d.tap("Done"))}`);
      await browser.pause(3500);
      await browser.back();
      await browser.pause(3000);
      await d.look("copy-read-only-dialog");
      const listBefore = (await shell(`ls -1A ${DOWNLOAD_DIR}; echo`)).split("\n").map((l) => l.trim());
      d.log(`Save a copy: ${String(await d.tap("Save a copy"))}`);
      await browser.pause(4000);
      const picker = await d.look("copy-after-tap");
      d.log(`after Save a copy: package ${String(picker["pkg"])}`);
      for (const confirm of ["Save", "SAVE", "Done", "OK"]) {
        if (await d.tap(confirm)) {
          d.log(`tapped ${confirm}`);
          break;
        }
      }
      await browser.pause(6000);
      const after = await d.look("copy-after-confirm");
      d.log(
        `after confirm: package ${String(after["pkg"])}; ${(after["names"] as string[]).filter((x) => /saved|copy|error|fail/i.test(x)).join(" | ") || "no text"}`,
      );
      const fresh = (await shell(`ls -1A ${DOWNLOAD_DIR}; echo`))
        .split("\n")
        .map((l) => l.trim())
        .filter((x) => x !== "" && !listBefore.includes(x));
      const info: Record<string, unknown> = {};
      for (const name of fresh) {
        const bytes = await pullBytes(`${DOWNLOAD_DIR}/${name}`).catch(() => Buffer.alloc(0));
        info[name] = { bytes: bytes.length, pdf: checkPdf(bytes).valid };
      }
      d.json("copy-new-files", info);
      d.log(`new files after Save a copy: ${fresh.join(" | ") || "none"}`);
      await d.state("after Save a copy", file.path, before);
    });
    d.save();
  });

  it("records a file picked through the Downloads root", async () => {
    const d = new D2("g2b");
    await d.probe("boot", async () => d.boot());
    const before = await snapshot(deviceSh);
    await d.probe("downloads root", async () => {
      const name = sentinelName(d.prefix, "writable.pdf");
      const path = `${DOWNLOAD_DIR}/${name}`;
      await placeBytes(name, buildPdf());
      const hashBefore = await deviceSha256(path);
      await tapOn(browser, AF.create, { ...d.common, name: "create" });
      await tapOn(browser, AF.openFile, { ...d.common, name: "open file" });
      await waitForeground(browser, DOCUMENTS_UI, "DocumentsUI", 30_000);
      await browser.pause(2000);
      d.log(`Show roots: ${String(await d.tap("Show roots"))}`);
      await browser.pause(2000);
      await d.look("root-roots");
      d.log(`Downloads: ${String(await d.tap("Downloads"))}`);
      await browser.pause(2500);
      await d.look("root-downloads-list");
      await browser.$(byText(name)).click();
      await waitForeground(browser, d.app.appPackage, "app", 30_000);
      await browser.pause(4000);
      await d.look("root-opened");
      d.log(`Edit PDF: ${String(await d.tap("Edit PDF"))}`);
      await browser.pause(2500);
      d.log(`Add text: ${String(await d.tap("Add text"))}`);
      await browser.pause(1500);
      d.log(`page tap: ${await d.tapPage()}`);
      await browser.pause(2500);
      d.log(`typing: ${await d.typeInFirstField("p3af writable")}`);
      d.log(`Done: ${String(await d.tap("Done"))}`);
      await browser.pause(3500);
      await d.state("edited, not left", path, before);
      await browser.back();
      await browser.pause(4000);
      const left = await d.look("root-after-back");
      d.log(
        `after Back: ${(left["names"] as string[]).filter((x) => /read-only|can.t be saved|discard|save a copy|saved/i.test(x)).join(" | ") || "no read-only dialog"}`,
      );
      await d.state("after Back", path, before);
      const hashAfter = await deviceSha256(path);
      d.log(
        `picked file digest before ${hashBefore?.slice(0, 16) ?? "?"} after ${hashAfter?.slice(0, 16) ?? "?"}: ${hashBefore === hashAfter ? "UNCHANGED (not written back)" : "CHANGED (written back)"}`,
      );
      const bytes = await pullBytes(path).catch(() => Buffer.alloc(0));
      d.log(`picked file now: ${String(bytes.length)} bytes, valid PDF ${String(checkPdf(bytes).valid)}`);
    });
    d.save();
  });
});
