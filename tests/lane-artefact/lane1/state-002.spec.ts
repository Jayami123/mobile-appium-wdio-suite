import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { checkPdf } from "../../../src/fixtures/artefact-pdf-check.js";
import { buildPdf } from "../../../src/fixtures/artefact-pdf.js";
import { DOWNLOAD_DIR, deviceSha256, placeBytes, pullBytes } from "../../../src/mobile/artefact/files.js";
import { classifyLogcat } from "../../../src/mobile/artefact/logcat.js";
import { openThroughPicker, waitForeground, type PickerLimits } from "../../../src/mobile/artefact/open.js";
import { pidOf } from "../../../src/mobile/artefact/process-death.js";
import { sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { shell } from "../../../src/oracles/adb.js";
import { editTexts, namesNow, tapByName, tapPageCanvas } from "./edit-support.js";
import { CaseRun } from "./support.js";

/**
 * P3-AF-STATE-002: an unsaved edit, memory pressure, process death, relaunch. Route observed in the third discovery (run
 * 47614760435, g3b): open a PDF through the picker; `Edit PDF`, `Add text`, tap the page, type (not `Done`); Home; `am kill` (the
 * system's way of ending a cached process; the process was gone); then the app comes back from Recents. Observed there: the app
 * starts at its HOME screen, not in the editor; the typed text is gone and nothing is offered; the working copy stays on disk
 * unchanged; the picked file is unchanged. Owner ruling: that is a DESIGN PIN, not a defect (the app has no autosave for an open
 * text box), recorded as an OBSERVATION and not labelled a bug. The assertions are therefore the plan's "no corruption" half: no
 * crash or ANR, the picked file byte-identical, every PDF the app keeps under `files/Documents/` valid and non-empty, and the app
 * usable again (its home or the editor on screen). Whether the editor came back, and whether the typed text did, is logged as the
 * observation (`OBSERVATION:` lines), never asserted. If the editor ever comes back with the text silently gone, that is a candidate
 * finding to escalate, so the log states it in those words.
 *
 * Wait limits (seconds): placing 10, picker route 34, Edit PDF 6, Add text 6, the field 6, background 6, process gone 6, the recents card
 * 8, app back 15, usable 8 = 105, reset 14 (6 + 8) = 119.
 */
const LIMITS: PickerLimits = { create: 6_000, openFile: 6_000, picker: 8_000, recent: 6_000, back: 8_000 };
const caseId = "P3-AF-STATE-002";
const TYPED = "p3af unsaved";

describe(`${caseId} unsaved edit, process death, relaunch from Recents`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);
  const docs = `/data/data/${c.app.appPackage}/files/Documents/`;

  before(async () => {
    await c.boot();
  });

  afterEach(async () => {
    await c.resetToHome(6_000, 8_000);
  });

  after(async () => {
    await c.leakCheck();
  });

  it(`${caseId} the app starts again, no file is corrupt and the picked file is unchanged`, async () => {
    const name = sentinelName(prefix, "death.pdf");
    const path = `${DOWNLOAD_DIR}/${name}`;
    try {
      await c.clearLogs();
      await placeBytes(name, buildPdf(), deviceSh, 10_000);
      const sourceHash = await deviceSha256(path);
      assert.notEqual(sourceHash, undefined, "the picked file is missing before the open");
      await openThroughPicker(browser, c.app, c.common, name, LIMITS);
      await tapByName("Edit PDF", 6_000);
      await tapByName("Add text", 6_000);
      await tapPageCanvas(c.log);
      const field = await waitReady(
        browser,
        async () => {
          const fields = await browser.$$("android.widget.EditText");
          return fields.length === 1 ? fields[0] : false;
        },
        { what: "one edit field", timeoutMs: 6_000 },
      );
      await field.setValue(TYPED);

      // Background it, then let the system end it (`am kill` only ends a cached process).
      await shell("input keyevent 3");
      await waitReady(browser, async () => (await browser.getCurrentPackage()) !== c.app.appPackage || undefined, {
        what: "the app in the background",
        timeoutMs: 6_000,
      });
      await shell(`am kill ${c.app.appPackage}`);
      await waitReady(browser, async () => (await pidOf(deviceSh, c.app.appPackage)) === undefined || undefined, {
        what: "the process to be gone",
        timeoutMs: 6_000,
      });

      // Back from Recents.
      await shell("input keyevent 187");
      await tapByName("Artefact", 8_000);
      await waitForeground(browser, c.app.appPackage, "app back from Recents", 15_000);
      const screen = await waitReady(
        browser,
        async () => {
          const names = await namesNow();
          if (names.includes("Done")) return "the editor" as const;
          return names.includes("Create") ? ("its home screen" as const) : false;
        },
        { what: "the app usable again", timeoutMs: 8_000 },
      );
      const texts = await editTexts();
      c.log(
        `${caseId} OBSERVATION: after the system killed the process and Recents brought the app back it shows ${screen}`,
      );
      c.log(
        `${caseId} OBSERVATION: the typed text is ${texts.some((t) => t.includes(TYPED)) ? "PRESENT" : "absent"} (edit fields: ${String(texts.length)}); ` +
          (screen === "the editor" && !texts.some((t) => t.includes(TYPED))
            ? "CANDIDATE FINDING: the editor came back with the typed text silently gone (escalate, do not label)"
            : "design pin: no autosave of an open text box"),
      );

      assert.equal(await deviceSha256(path), sourceHash, "the picked file changed");
      const kept = (await deviceSh(`find ${docs} -type f -name '*.pdf' 2>/dev/null; echo`))
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.endsWith(".pdf"));
      c.log(`${caseId}: PDFs kept by the app: ${kept.map((l) => l.replace(docs, "")).join(" | ") || "none"}`);
      for (const file of kept) {
        const bytes = await pullBytes(file);
        assert.ok(bytes.length > 0, `${file} is zero-byte`);
        const verdict = checkPdf(bytes);
        assert.equal(verdict.valid, true, `${file} is not a valid PDF: ${verdict.reason}`);
      }
      const log = await c.saveLogcat("state-002");
      const crash = classifyLogcat(log, c.app.appPackage);
      assert.equal(crash.crash, false, `crash in logcat: ${crash.lines.join(" | ")}`);
      assert.equal(crash.anr, false, `ANR in logcat: ${crash.lines.join(" | ")}`);
    } catch (error) {
      await c.evidence("state-002").catch(() => undefined);
      throw error;
    } finally {
      await c.cleanup(caseId, prefix);
    }
  });
});
