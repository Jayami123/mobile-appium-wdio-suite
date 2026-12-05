import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import {
  buildPdf,
  FIXTURE_NAME,
  fixtureExists,
  mediaStoreHasFixture,
  placeFixture,
  removeFixture,
} from "../../src/fixtures/artefact-pdf.js";
import { classifyLogcat } from "../../src/mobile/artefact/logcat.js";
import { checkRendered } from "../../src/mobile/artefact/render.js";
import { AF, AF_HANDLERS, DOCUMENTS_UI, VIEWER_PAGE_COUNT, VIEWER_TITLE } from "../../src/mobile/artefact/screens.js";
import { viewerMarkerShown } from "../../src/mobile/artefact/viewer.js";
import { launchFresh } from "../../src/mobile/device.js";
import { readAppIdentity } from "../../src/mobile/pins.js";
import { waitReady } from "../../src/mobile/ready.js";
import { settle } from "../../src/mobile/settle.js";
import { SmokeRun } from "../../src/mobile/smoke-run.js";
import { tapOn } from "../../src/mobile/typing.js";
import { dumpLogcat, screenshot, shell } from "../../src/oracles/adb.js";

/**
 * P3-AF-SMOKE-001: Artefact opens a generated PDF from the file list. Home, `Create`, `Open file`, the system picker
 * (DocumentsUI, Recent), the fixture by its exact text, then the viewer. The route, markers and threshold were frozen
 * from two discovery runs (docs/evidence/p3-af-smoke.md).
 *
 * Wait limits (seconds): fixture indexed 20, launch 90, first-run overlays 90, tap Create 30, tap Open file 30, picker
 * foreground 30, fixture in Recent 20, back in the app 30, viewer marker 30, render 30, plus two page-source snapshots
 * of up to 30 = 460. That is below the mocha timeout (660), which is below the 840 s command cap, which is below the
 * 22 minute step cap. The adb calls between the waits are single commands of a few milliseconds each.
 */
describe("P3-AF-SMOKE-001 Artefact opens a generated PDF from the file list", () => {
  it("opens the PDF through the picker and shows it in the viewer", async () => {
    const run = new SmokeRun("artefact");
    const app = readAppIdentity(process.cwd(), "artefact");
    const common = { handlers: run.watch(AF_HANDLERS), log: run.log };
    const local = mkdtempSync(join(tmpdir(), "artefact-fixture-"));
    const step = async (name: string, work: () => Promise<string>): Promise<void> => {
      run.log(`step: ${name}`);
      run.log(`${name}: ${await work()}`);
    };

    try {
      await step("fixture-placed", async () => {
        const file = join(local, FIXTURE_NAME);
        writeFileSync(file, buildPdf());
        await placeFixture(file);
        await waitReady(browser, mediaStoreHasFixture, { what: "fixture known to MediaStore", timeoutMs: 20_000 });
        return "pushed, listed by MediaStore";
      });

      await step("launch", async () => {
        await launchFresh(browser, app, run.log);
        return "launched";
      });

      await step("first-run", async () => {
        const fired = await settle(browser, {
          ...common,
          what: "first-run overlays",
          target: AF.create,
          quietMs: 4000,
          timeoutMs: 90_000,
        });
        await run.snapshot(browser, "home");
        return `overlays cleared: ${fired.join(", ") || "none"}`;
      });

      await step("open-create", async () => {
        await tapOn(browser, AF.create, { ...common, name: "create" });
        return "clicked";
      });

      await step("open-file", async () => {
        await tapOn(browser, AF.openFile, { ...common, name: "open file" });
        return "clicked";
      });

      // The package, not the page source: the page source lagged behind the window in discovery.
      await step("picker", async () => {
        await waitReady(browser, async () => (await browser.getCurrentPackage()) === DOCUMENTS_UI, {
          what: "DocumentsUI in the foreground",
          timeoutMs: 30_000,
        });
        try {
          await waitReady(browser, async () => browser.$(AF.fixture).isExisting(), {
            what: "fixture in DocumentsUI Recent",
            timeoutMs: 20_000,
          });
        } catch {
          throw new Error("fixture not in DocumentsUI Recent");
        }
        await browser.$(AF.fixture).click();
        return "fixture found in Recent by its exact text and clicked";
      });

      await step("viewer", async () => {
        await waitReady(browser, async () => (await browser.getCurrentPackage()) === app.appPackage, {
          what: "app back in the foreground",
          timeoutMs: 30_000,
        });
        // Both markers, the title above the page count; never the absence of home nodes (they stay in the tree under the
        // viewer). One page-source read per poll, no single-element query that a home entry could make ambiguous.
        const shown = await waitReady(
          browser,
          async () => viewerMarkerShown(await browser.getPageSource(), VIEWER_TITLE, VIEWER_PAGE_COUNT),
          { what: "viewer marker (Page 1 of 1 with the file name above it)", timeoutMs: 30_000 },
        );
        assert.equal(shown, true, "the viewer marker is not displayed");
        return "marker displayed";
      });

      await step("render", async () => {
        const stats = await waitReady(
          browser,
          async () => {
            const result = checkRendered(await screenshot());
            return result.rendered ? result.stats : false;
          },
          { what: "page region not blank", timeoutMs: 30_000 },
        );
        await run.snapshot(browser, "viewer");
        return `non-background fraction ${stats.nonBackground.toFixed(5)} (threshold 0.005, page region)`;
      });

      await step("logcat-and-process", async () => {
        const log = (await dumpLogcat()).toString("utf8");
        writeFileSync(
          join(process.cwd(), "artifacts", "artefact", "run", "logcat-viewer.txt"),
          log.split("\n").slice(-250).join("\n"),
        );
        const verdict = classifyLogcat(log, app.appPackage);
        assert.equal(verdict.crash, false, `crash in logcat: ${verdict.lines.join(" | ")}`);
        assert.equal(verdict.anr, false, `ANR in logcat: ${verdict.lines.join(" | ")}`);
        const pid = (await shell(`pidof ${app.appPackage}`)).trim();
        assert.match(pid, /^\d+/, "the app process is not alive");
        return "no crash or ANR for the package, process alive";
      });

      await step("cleanup", async () => {
        await removeFixture();
        assert.equal(await fixtureExists(), false, "the fixture is still on the device");
        return "fixture removed";
      });
      run.log(`overlays closed, in order: ${run.fired.join(", ") || "none"}`);
    } finally {
      try {
        await removeFixture();
      } catch {
        run.log("fixture removal after the run failed");
      }
      rmSync(local, { recursive: true, force: true });
    }
  });
});
