import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { checkPdf } from "../../../src/fixtures/artefact-pdf-check.js";
import { buildDocx } from "../../../src/fixtures/artefact-ooxml.js";
import { DOWNLOAD_DIR, placeBytes, pullBytes } from "../../../src/mobile/artefact/files.js";
import { diffSnapshots, snapshot } from "../../../src/mobile/artefact/mediastore.js";
import { exportedPdfRows, savedAsName } from "../../../src/mobile/artefact/exports.js";
import { byText } from "../../../src/mobile/artefact/nodes.js";
import { openThroughPicker, type PickerLimits } from "../../../src/mobile/artefact/open.js";
import { listQaOwned, sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { namesNow } from "./edit-support.js";
import { CaseRun } from "./support.js";

/**
 * P3-AF-RACE-001: double-tap Save or Export. "Save or Export" is the control discovery found (run 47612285793, e1a): on a DOCX in
 * the viewer, `Export as PDF` writes `<title>.pdf` to Downloads at once and shows `Saved as <name> in Downloads (7.8 KB)` with an
 * `Open` action. (`Save as` opens a format sheet instead; its rows were not exercised.) Oracle (plan): exactly one output file, and
 * it is valid. Counted from the MediaStore diff and from Downloads, and the file is pulled to the host and checked as a PDF.
 * Two variants, both recorded: two element `click()` calls issued back to back with no wait, and one W3C double tap anchored to
 * the element (`mobile: doubleClickGesture`, a deviation: no element-API double tap).
 *
 * Wait limits (seconds): placing 10, picker route 34, the control 8, the confirmation 15, count stable 10 = 77, reset 30 = 107.
 */
const LIMITS: PickerLimits = { create: 6_000, openFile: 6_000, picker: 8_000, recent: 6_000, back: 8_000 };
const caseId = "P3-AF-RACE-001";

describe(`${caseId} double-tap Export as PDF makes one valid file`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);

  before(async () => {
    await c.boot();
  });

  afterEach(async () => {
    await c.resetToHome();
  });

  after(async () => {
    await c.leakCheck();
  });

  for (const variant of ["two back-to-back clicks", "one double tap gesture"] as const) {
    it(`${caseId} ${variant}: exactly one exported PDF, valid`, async () => {
      const name = sentinelName(prefix, `${variant === "two back-to-back clicks" ? "clicks" : "double"}.docx`);
      try {
        await c.clearLogs();
        await placeBytes(name, buildDocx(["ARTEFACT LANE ONE"]), deviceSh, 10_000);
        await openThroughPicker(browser, c.app, c.common, name, LIMITS);
        const selector = byText("Export as PDF");
        await waitReady(browser, async () => (await browser.$$(selector)).length > 0 || undefined, {
          what: "Export as PDF on screen",
          timeoutMs: 8_000,
        });
        const before = await snapshot(deviceSh);
        const control = (await browser.$$(selector))[0];
        assert.notEqual(control, undefined, "Export as PDF vanished before the tap");
        if (control === undefined) return;
        if (variant === "two back-to-back clicks") {
          await control.click();
          await control.click();
        } else {
          c.log("deviation: W3C double tap anchored to the Export as PDF element (no element-API double tap)");
          await browser.execute("mobile: doubleClickGesture", { elementId: control.elementId });
        }
        const saved = await waitReady(
          browser,
          async () => (await namesNow()).map(savedAsName).find((n) => n !== undefined) ?? false,
          { what: "the Saved as confirmation", timeoutMs: 15_000 },
        );
        c.log(`${caseId} ${variant}: the app says it saved ${saved}`);
        // The count must stop changing: unchanged for 3 s (a second export would land within that).
        let last = -1;
        let since = Date.now();
        await waitReady(
          browser,
          async () => {
            const rows = exportedPdfRows(diffSnapshots(before, await snapshot(deviceSh)).added, prefix);
            if (rows.length !== last) {
              last = rows.length;
              since = Date.now();
            }
            return last >= 1 && Date.now() - since >= 3_000 ? true : false;
          },
          { what: "the exported-file count to settle", timeoutMs: 10_000 },
        );
        const rows = exportedPdfRows(diffSnapshots(before, await snapshot(deviceSh)).added, prefix);
        const files = (await listQaOwned(deviceSh, DOWNLOAD_DIR, prefix)).filter((f) => /\.pdf$/i.test(f));
        c.log(
          `${caseId} ${variant}: MediaStore rows [${rows.map((r) => r.name).join(" | ")}], Downloads files [${files.join(" | ")}]`,
        );
        assert.equal(rows.length, 1, `expected one exported PDF row, saw ${String(rows.length)}`);
        assert.equal(files.length, 1, `expected one exported PDF file in Downloads, saw ${String(files.length)}`);
        const file = files[0];
        assert.notEqual(file, undefined);
        if (file === undefined) return;
        const verdict = checkPdf(await pullBytes(`${DOWNLOAD_DIR}/${file}`));
        assert.equal(verdict.valid, true, `the exported file is not a valid PDF: ${verdict.reason}`);
        await c.assertHealthy("race-001");
      } catch (error) {
        await c.evidence(`race-001-${variant.replace(/\W+/g, "-")}`).catch(() => undefined);
        throw error;
      } finally {
        await c.cleanup(caseId, prefix);
      }
    });
  }
});
