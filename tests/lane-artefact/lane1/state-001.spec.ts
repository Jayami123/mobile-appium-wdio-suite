import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { buildPdf } from "../../../src/fixtures/artefact-pdf.js";
import { DeviceState } from "../../../src/mobile/artefact/device-state.js";
import { placeBytes } from "../../../src/mobile/artefact/files.js";
import { openThroughPicker, type PickerLimits } from "../../../src/mobile/artefact/open.js";
import { sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { editTexts, tapByName, tapPageCanvas } from "./edit-support.js";
import { CaseRun } from "./support.js";

/**
 * P3-AF-STATE-001: unsaved text-box entry, rotate (the manifest handles orientation changes itself, so the activity is not
 * recreated). Oracle (plan): the text is kept and there is no duplicate box. The route is the one observed in discovery e2
 * (run 47612285793): open the PDF through the picker; `Edit PDF`; `Add text`; tap the page; one edit field; type; rotate to
 * landscape and back to portrait. Observed there: in landscape the field was not in the tree at all (0 fields, only `Done` and
 * `Page 1 of 1`), and back in portrait it held the text again, so the assertions are made in portrait, before and after.
 * Rotation uses `settings put system` and is restored in `afterEach` (a failed restore throws `RESTORE FAILED`).
 *
 * Wait limits (seconds): placing 10, picker route 34, Edit PDF 6, Add text 6, field 6, landscape 8, portrait 8 = 78, reset 30 = 108.
 */
const LIMITS: PickerLimits = { create: 6_000, openFile: 6_000, picker: 8_000, recent: 6_000, back: 8_000 };
const caseId = "P3-AF-STATE-001";
const TEXT = "p3af rotate";

describe(`${caseId} unsaved text-box entry survives a rotation`, () => {
  const c = new CaseRun();
  const state = new DeviceState(deviceSh);
  const prefix = sentinelPrefix(c.runId, caseId);

  before(async () => {
    await c.boot();
  });

  afterEach(async () => {
    try {
      await state.restoreAll();
    } finally {
      await c.resetToHome();
    }
  });

  after(async () => {
    await c.leakCheck();
  });

  it(`${caseId} the text is kept and there is no duplicate box after landscape and back`, async () => {
    const name = sentinelName(prefix, "rotate.pdf");
    try {
      await c.clearLogs();
      await placeBytes(name, buildPdf(), deviceSh, 10_000);
      await openThroughPicker(browser, c.app, c.common, name, LIMITS);
      await tapByName("Edit PDF", 6_000);
      await tapByName("Add text", 6_000);
      await tapPageCanvas(c.log);
      const typed = await waitReady(
        browser,
        async () => {
          const fields = await browser.$$("android.widget.EditText");
          return fields.length === 1 ? fields[0] : false;
        },
        { what: "one edit field after the page tap", timeoutMs: 6_000 },
      );
      await typed.setValue(TEXT);
      assert.deepEqual(await editTexts(), [TEXT], "the text box does not hold the typed text before the rotation");

      await state.rotate(true);
      await waitReady(browser, async () => (await browser.getOrientation()) === "LANDSCAPE" || undefined, {
        what: "landscape",
        timeoutMs: 8_000,
      });
      c.log(`${caseId}: in landscape the edit fields are [${(await editTexts()).join(" | ")}]`);
      await state.rotate(false);
      await waitReady(browser, async () => (await browser.getOrientation()) === "PORTRAIT" || undefined, {
        what: "portrait",
        timeoutMs: 8_000,
      });
      const after = await waitReady(
        browser,
        async () => {
          const texts = await editTexts();
          return texts.length > 0 ? texts : false;
        },
        { what: "the text box back in portrait", timeoutMs: 8_000 },
      );
      assert.deepEqual(after, [TEXT], "after the rotation the box must hold the text, once (no duplicate, no loss)");
      await c.assertHealthy("state-001");
    } catch (error) {
      await c.evidence("state-001").catch(() => undefined);
      // The intermittent crash of run 47615716393 stays unlabelled (a flaky suspected product bug, no expectDefect): keep the whole logs.
      await c.keepCrashEvidence(caseId, "state-001");
      throw error;
    } finally {
      await c.cleanup(caseId, prefix);
    }
  });
});
