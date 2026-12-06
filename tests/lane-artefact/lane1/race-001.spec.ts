import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { checkPdf } from "../../../src/fixtures/artefact-pdf-check.js";
import { buildDocx } from "../../../src/fixtures/artefact-ooxml.js";
import { DOWNLOAD_DIR, placeBytes, pullBytes } from "../../../src/mobile/artefact/files.js";
import { exportCountFailure, exportedPdfRows, savedAsName } from "../../../src/mobile/artefact/exports.js";
import { expectDefect } from "../../../src/mobile/artefact/known-bug.js";
import { diffSnapshots, snapshot } from "../../../src/mobile/artefact/mediastore.js";
import { openThroughPicker, type PickerLimits } from "../../../src/mobile/artefact/open.js";
import { listQaOwned, sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { nodeFlags } from "../../../src/mobile/artefact/probe-nodes.js";
import { namesNow, waitForName } from "./edit-support.js";
import { CaseRun } from "./support.js";

/**
 * P3-AF-RACE-001: double-tap Save or Export. "Save or Export" is the control discovery found (run 47612285793, e1a): on a DOCX in
 * the viewer, `Export as PDF` writes `<title>.pdf` to Downloads at once and shows `Saved as <name> in Downloads (7.8 KB)` with an
 * `Open` action. (`Save as` opens a format sheet instead; its rows were not exercised.) Plan oracle: exactly one output file, and
 * it is valid. Two variants, both recorded: two element `click()` calls issued back to back with no wait, and one W3C double tap
 * anchored to the element (`mobile: doubleClickGesture`, a deviation: no element-API double tap).
 *
 * Run 47613760281 saw TWO files in both variants (`<title>.pdf` and `<title> (1).pdf`): docs/findings/P3-AF-BUG-002-double-export-two-files.md.
 * So each variant is split. The guard test holds the setup and every other assertion (the app confirms the export, every file it
 * wrote is a valid PDF, no crash or ANR) and must pass. The known-bug test holds only the labelled assertion, "exactly one exported
 * file", inside `expectDefect`, so it passes while two files are made and fails with `DefectGone` when there is one.
 *
 * Wait limits per test (seconds): placing 10, picker route 34, the control 8, the confirmation 15, count stable 10 = 77, reset 30
 * = 107. Per suite: boot 150 + 4 x 107 = 578.
 */
const LIMITS: PickerLimits = { create: 6_000, openFile: 6_000, picker: 8_000, recent: 6_000, back: 8_000 };
const caseId = "P3-AF-RACE-001";
const BUG = "P3-AF-BUG-002";
const BUG_EVIDENCE = "run 47613760281 (two variants, two files each: <title>.pdf and <title> (1).pdf)";

type Variant = "two back-to-back clicks" | "one double tap gesture";
const VARIANTS: readonly Variant[] = ["two back-to-back clicks", "one double tap gesture"];

describe(`${caseId} double-tap Export as PDF`, () => {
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

  /** Places a DOCX, opens it, double-taps `Export as PDF`, waits for the count to settle, and hands the result to `judge`. */
  async function exportTwice(
    variant: Variant,
    tag: string,
    judge: (result: { rows: string[]; files: string[]; fair: boolean }) => Promise<void>,
  ): Promise<void> {
    const name = sentinelName(prefix, `${tag}.docx`);
    try {
      await c.clearLogs();
      await placeBytes(name, buildDocx(["ARTEFACT LANE ONE"]), deviceSh, 10_000);
      await openThroughPicker(browser, c.app, c.common, name, LIMITS);
      // The label is a text or a content description depending on the screen: find it by name, either way.
      const selector = await waitForName("Export as PDF", 8_000);
      const before = await snapshot(deviceSh);
      const control = (await browser.$$(selector))[0];
      if (control === undefined) throw new Error("Export as PDF vanished before the tap");
      // Fairness (owner condition): the control must be enabled and displayed when the second tap lands. Read from the page source
      // between the taps of variant 1; variant 2 is one atomic gesture with no moment between the taps, so it is read just before.
      const flags = async (): Promise<{ usable: boolean; text: string }> => {
        const f = nodeFlags(await browser.getPageSource(), "Export as PDF");
        return {
          usable: f !== undefined && f.enabled && f.displayed,
          text:
            f === undefined
              ? "not in the page source"
              : `page source enabled=${String(f.enabled)} displayed=${String(f.displayed)}`,
        };
      };
      let fair = false;
      if (variant === "two back-to-back clicks") {
        await control.click();
        const between = await flags();
        fair = between.usable;
        c.log(`fairness: between the two taps Export as PDF is ${between.text}; usable=${String(fair)}`);
        const again = (await browser.$$(selector))[0] ?? control;
        await again.click();
      } else {
        const beforeTap = await flags();
        fair = beforeTap.usable;
        c.log(
          `fairness: before the double tap (one atomic gesture) Export as PDF is ${beforeTap.text}; usable=${String(fair)}`,
        );
        c.log("deviation: W3C double tap anchored to the Export as PDF element (no element-API double tap)");
        await browser.execute("mobile: doubleClickGesture", { elementId: control.elementId });
      }
      const saved = await waitReady(
        browser,
        async () => (await namesNow()).map(savedAsName).find((n) => n !== undefined) ?? false,
        {
          what: "the Saved as confirmation",
          timeoutMs: 15_000,
        },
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
      const rows = exportedPdfRows(diffSnapshots(before, await snapshot(deviceSh)).added, prefix).map((r) => r.name);
      const files = (await listQaOwned(deviceSh, DOWNLOAD_DIR, prefix)).filter((f) => /\.pdf$/i.test(f));
      c.log(`${caseId} ${variant}: MediaStore rows [${rows.join(" | ")}], Downloads files [${files.join(" | ")}]`);
      await judge({ rows, files, fair });
    } catch (error) {
      await c.evidence(`race-001-${tag}`).catch(() => undefined);
      throw error;
    } finally {
      await c.cleanup(caseId, prefix);
    }
  }

  for (const variant of VARIANTS) {
    const tag = variant === "two back-to-back clicks" ? "clicks" : "double";

    it(`${caseId} ${variant} guard: the app exports, every file it wrote is a valid PDF, no crash`, async () => {
      await exportTwice(variant, `${tag}-guard`, async ({ files, fair }) => {
        assert.equal(fair, true, "Export as PDF was not enabled and displayed when the second tap landed");
        assert.ok(files.length >= 1, "no exported PDF in Downloads");
        for (const file of files) {
          const bytes = await pullBytes(`${DOWNLOAD_DIR}/${file}`);
          const verdict = checkPdf(bytes);
          assert.equal(verdict.valid, true, `${file} is not a valid PDF: ${verdict.reason}`);
        }
        await c.assertHealthy(`race-001-${tag}-guard`);
      });
    });

    it(`${caseId} ${variant} known bug ${BUG}: exactly one exported file (expected to fail while the bug exists)`, async () => {
      await exportTwice(variant, `${tag}-bug`, async ({ rows, files }) => {
        await expectDefect(
          BUG,
          BUG_EVIDENCE,
          () => {
            const reason = exportCountFailure(rows, files);
            return reason === undefined ? Promise.resolve() : Promise.reject(new Error(reason));
          },
          c.log,
        );
      });
    });
  }
});
