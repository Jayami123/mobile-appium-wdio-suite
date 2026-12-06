import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { checkPdf } from "../../../src/fixtures/artefact-pdf-check.js";
import { buildPdf } from "../../../src/fixtures/artefact-pdf.js";
import { deviceSha256, placeBytes, pullBytes } from "../../../src/mobile/artefact/files.js";
import { openThroughPicker, relaunchWithoutClearing, type PickerLimits } from "../../../src/mobile/artefact/open.js";
import { largestInnerNode, parseBounds } from "../../../src/mobile/artefact/probe-nodes.js";
import { killApp, pidOf, sampleSignature } from "../../../src/mobile/artefact/process-death.js";
import { sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { namesNow, tapByName, waitForName } from "./edit-support.js";
import { CaseRun } from "./support.js";

/**
 * P3-AF-KILL-002: annotate a PDF, then kill the process right after leaving the tool. Route observed in discovery e2 (run
 * 47612285793): open through the picker; `Draw`; a stroke (`Undo` appears); `Done`, which returns to the viewer toolbar
 * (`Comment`, `Highlight`, `Draw`, `Undo or redo`). The kill is triggered by that polled signal (the toolbar is back and `Done`
 * is gone), never by a sleep. PLAN CORRECTION (docs/plans/2026-12-06-p3-af-lane1.md): a file picked from DocumentsUI Recent is
 * read-only for the app (leaving after an edit asks "File is read-only ... Save a copy"), so the annotation lives only in the
 * private working copy under `files/Documents/<hash>/`, which is the file the kill can damage. Oracle (plan, re-targeted): after
 * the kill the PICKED file is byte-identical, every PDF the app keeps under `files/Documents/` is valid (never zero-byte or
 * invalid), the app starts again, and the same file opens again. The hash of the working copy before and after is recorded.
 *
 * Wait limits (seconds): placing 10, picker route 34, Draw 6, Undo 6, Done 6, toolbar 6, relaunch 15, reopen 12 = 95, reset 20 = 115.
 */
const LIMITS: PickerLimits = { create: 6_000, openFile: 6_000, picker: 8_000, recent: 6_000, back: 8_000 };
const caseId = "P3-AF-KILL-002";

describe(`${caseId} kill right after leaving the Draw tool`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);
  const docs = `/data/data/${c.app.appPackage}/files/Documents/`;

  before(async () => {
    await c.boot();
  });

  afterEach(async () => {
    await c.resetToHome(10_000, 10_000);
  });

  after(async () => {
    await c.leakCheck();
  });

  it(`${caseId} the picked PDF is unchanged, the working copy is valid, and the file opens again`, async () => {
    const name = sentinelName(prefix, "draw.pdf");
    const title = name.replace(/\.[^.]+$/, "");
    const path = `/sdcard/Download/${name}`;
    try {
      await c.clearLogs();
      await placeBytes(name, buildPdf(), deviceSh, 10_000);
      const before = await deviceSha256(path);
      await openThroughPicker(browser, c.app, c.common, name, LIMITS);
      await tapByName("Draw", 6_000);
      await waitForName("Draw freeform", 6_000);
      const size = await browser.getWindowSize();
      const anchor = largestInnerNode(await browser.getPageSource(), size.width * size.height);
      const b = anchor === undefined ? undefined : parseBounds(anchor.bounds);
      if (anchor === undefined || b === undefined) throw new Error("no page canvas found to anchor the stroke");
      c.log(`deviation: stroke anchored to the page canvas ${anchor.bounds} (no element-API form for drawing)`);
      await browser.execute("mobile: dragGesture", {
        startX: b.left + 40,
        startY: b.top + 80,
        endX: b.right - 40,
        endY: b.top + 140,
        speed: 400,
      });
      await waitForName("Undo", 6_000);
      const working = await sampleSignature(deviceSh, [docs]);
      await tapByName("Done", 6_000);
      // The signal: the viewer toolbar is back (`Comment`) and the tool bar's `Done` is gone. Then kill at once.
      await waitReady(
        browser,
        async () => {
          const names = await namesNow();
          return names.includes("Comment") && !names.includes("Done") ? true : false;
        },
        { what: "the viewer toolbar after leaving the tool", timeoutMs: 6_000 },
      );
      const killedAt = await killApp(deviceSh, c.app.appPackage, "kill-9");
      const duringWindow = await sampleSignature(deviceSh, [docs]);
      c.log(
        `${caseId}: killed at ${String(killedAt)}; working-copy listing before ${working.replace(/\n/g, " | ")}; right after ${duringWindow.replace(/\n/g, " | ")}`,
      );
      await waitReady(browser, async () => (await pidOf(deviceSh, c.app.appPackage)) === undefined || undefined, {
        what: "the process to be gone",
        timeoutMs: 6_000,
      });

      // After the kill: the picked file, the working copies, then a fresh start and the same file again.
      assert.equal(await deviceSha256(path), before, "the picked PDF changed");
      const listing = (await deviceSh(`find ${docs} -type f -name '*.pdf' 2>/dev/null; echo`))
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.endsWith(".pdf"));
      c.log(
        `${caseId}: PDFs kept by the app after the kill: ${listing.length === 0 ? "none" : listing.map((l) => l.replace(docs, "")).join(" | ")}`,
      );
      for (const file of listing) {
        const bytes = await pullBytes(file);
        const verdict = checkPdf(bytes);
        c.log(
          `${caseId}: ${file.replace(docs, "")}: ${String(bytes.length)} bytes, sha256 ${(await deviceSha256(file))?.slice(0, 16) ?? "?"}, ${verdict.valid ? "valid" : `INVALID (${verdict.reason})`}`,
        );
        assert.ok(bytes.length > 0, `${file} is zero-byte after the kill`);
        assert.equal(verdict.valid, true, `${file} is not a valid PDF after the kill: ${verdict.reason}`);
      }
      await relaunchWithoutClearing(browser, c.app, c.log, 15_000);
      await openThroughPicker(browser, c.app, c.common, name, LIMITS);
      const outcome = await c.waitOutcome(title, 12_000);
      assert.equal(outcome.kind, "viewer", `the PDF did not open again after the kill (${outcome.kind})`);
      assert.equal(await deviceSha256(path), before, "the picked PDF changed after reopening");
      await c.assertHealthy("kill-002");
    } catch (error) {
      await c.evidence("kill-002").catch(() => undefined);
      throw error;
    } finally {
      await c.cleanup(caseId, prefix);
    }
  });
});
