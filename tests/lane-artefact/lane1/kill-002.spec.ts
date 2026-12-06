import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { checkPdf } from "../../../src/fixtures/artefact-pdf-check.js";
import { buildPdf } from "../../../src/fixtures/artefact-pdf.js";
import { DOWNLOAD_DIR, deviceSha256, placeBytes, pullBytes } from "../../../src/mobile/artefact/files.js";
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
 * (`Comment`, `Highlight`, `Draw`, `Undo or redo`). On a fresh install the first annotation tool asks `Your name on comments`
 * (`Your name`, `Skip`, `Save`), seen in run 47613169141 after `Draw` and in discovery after `Comment`; the name is typed and saved,
 * as in the discovery's comment flow. The kill is triggered by the polled signal (the toolbar is back and `Done` is gone), never by
 * a sleep. PLAN CORRECTION (docs/plans/2026-12-06-p3-af-lane1.md): a file picked from DocumentsUI Recent is read-only for the app
 * (leaving after an edit asks "File is read-only ... Save a copy"), so the annotation lives only in the private working copy under
 * `files/Documents/<hash>/`, which is the file the kill can damage. Oracle (plan, re-targeted): after the kill the PICKED file is
 * byte-identical, every PDF the app keeps under `files/Documents/` is valid (never zero-byte or invalid), and the same file opens
 * again after a fresh start. The hash of each kept file is logged.
 *
 * Two cases share one file. Wait limits per case (seconds): the kill case: placing 10, picker route 34, Draw 6, name prompt 6,
 * Save 4, `Draw freeform` 8, `Undo` 6, `Done` 6, toolbar 6, process gone 6 = 92, reset 20 = 112. The reopen case: relaunch 15,
 * picker route 34, outcome 12 = 61, reset 20 = 81. Per suite: boot 150 + 112 + 81 = 343.
 */
const LIMITS: PickerLimits = { create: 6_000, openFile: 6_000, picker: 8_000, recent: 6_000, back: 8_000 };
const caseId = "P3-AF-KILL-002";

describe(`${caseId} kill right after leaving the Draw tool`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);
  const name = sentinelName(prefix, "draw.pdf");
  const title = name.replace(/\.[^.]+$/, "");
  const path = `${DOWNLOAD_DIR}/${name}`;
  const docs = `/data/data/${c.app.appPackage}/files/Documents/`;
  let sourceHash: string | undefined;

  before(async () => {
    await c.boot();
  });

  afterEach(async () => {
    await c.resetToHome(10_000, 10_000);
  });

  after(async () => {
    try {
      await c.cleanup(caseId, prefix);
    } finally {
      await c.leakCheck();
    }
  });

  it(`${caseId} killed right after Done: the picked PDF is unchanged and every kept PDF is valid`, async () => {
    try {
      await c.clearLogs();
      await placeBytes(name, buildPdf(), deviceSh, 10_000);
      sourceHash = await deviceSha256(path);
      assert.notEqual(sourceHash, undefined, "the picked file is missing before the open");
      await openThroughPicker(browser, c.app, c.common, name, LIMITS);
      await tapByName("Draw", 6_000);
      // First use of an annotation tool on a fresh install: the name prompt. Type a name and save it, as the comment flow did.
      const first = await waitReady(
        browser,
        async () => {
          const names = await namesNow();
          if (names.includes("Your name on comments")) return "prompt" as const;
          return names.includes("Draw freeform") ? ("tool" as const) : false;
        },
        { what: "the name prompt or the Draw tool", timeoutMs: 6_000 },
      );
      if (first === "prompt") {
        c.log(`${caseId}: the name prompt is shown on first use`);
        const field = await waitReady(
          browser,
          async () => {
            const fields = await browser.$$("android.widget.EditText");
            return fields.length === 1 ? fields[0] : false;
          },
          { what: "the name field", timeoutMs: 6_000 },
        );
        await field.setValue("p3af");
        await tapByName("Save", 4_000);
      }
      await waitForName("Draw freeform", 8_000);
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
      const after = await sampleSignature(deviceSh, [docs]);
      c.log(
        `${caseId}: killed at ${String(killedAt)}; working-copy listing before ${working.replace(/\n/g, " | ")}; right after ${after.replace(/\n/g, " | ")}`,
      );
      await waitReady(browser, async () => (await pidOf(deviceSh, c.app.appPackage)) === undefined || undefined, {
        what: "the process to be gone",
        timeoutMs: 6_000,
      });

      assert.equal(await deviceSha256(path), sourceHash, "the picked PDF changed");
      const kept = (await deviceSh(`find ${docs} -type f -name '*.pdf' 2>/dev/null; echo`))
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.endsWith(".pdf"));
      c.log(
        `${caseId}: PDFs kept by the app after the kill: ${kept.length === 0 ? "none" : kept.map((l) => l.replace(docs, "")).join(" | ")}`,
      );
      for (const file of kept) {
        const bytes = await pullBytes(file);
        const verdict = checkPdf(bytes);
        c.log(
          `${caseId}: ${file.replace(docs, "")}: ${String(bytes.length)} bytes, sha256 ${(await deviceSha256(file))?.slice(0, 16) ?? "?"}, ${verdict.valid ? "valid" : `INVALID (${verdict.reason})`}`,
        );
        assert.ok(bytes.length > 0, `${file} is zero-byte after the kill`);
        assert.equal(verdict.valid, true, `${file} is not a valid PDF after the kill: ${verdict.reason}`);
      }
    } catch (error) {
      await c.evidence("kill-002").catch(() => undefined);
      throw error;
    }
  });

  it(`${caseId} after the kill and a fresh start the same PDF opens again, unchanged`, async () => {
    try {
      assert.notEqual(sourceHash, undefined, "the first case did not record the picked file's hash");
      await c.clearLogs();
      await relaunchWithoutClearing(browser, c.app, c.log, 15_000);
      await openThroughPicker(browser, c.app, c.common, name, LIMITS);
      const outcome = await c.waitOutcome(title, 12_000);
      assert.equal(outcome.kind, "viewer", `the PDF did not open again after the kill (${outcome.kind})`);
      assert.equal(await deviceSha256(path), sourceHash, "the picked PDF changed after reopening");
      await c.assertHealthy("kill-002-reopen");
    } catch (error) {
      await c.evidence("kill-002-reopen").catch(() => undefined);
      throw error;
    }
  });
});
