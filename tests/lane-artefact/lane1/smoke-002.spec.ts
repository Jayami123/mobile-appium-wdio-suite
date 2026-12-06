import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { buildDocx, docxHasText } from "../../../src/fixtures/artefact-ooxml.js";
import { checkZip } from "../../../src/fixtures/artefact-zip.js";
import { DOWNLOAD_DIR, deviceSha256, placeBytes, pullBytes } from "../../../src/mobile/artefact/files.js";
import { openThroughPicker, type PickerLimits } from "../../../src/mobile/artefact/open.js";
import { listQaOwned, sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { editTexts, tapByName, tapPageCanvas } from "./edit-support.js";
import { CaseRun } from "./support.js";

/**
 * P3-AF-SMOKE-002: edit text in a DOCX fixture and close. Plan oracle: host check, the file is a valid zip and the text changed.
 * Route observed in the third discovery (run 47614760435, g1a): open the DOCX through the picker; `Edit PDF` (the DOCX editing bar:
 * `Done`, `Undo`, `Redo`, `Bold`, `Italic`, `Underline`, `Bullets`); tap the page, which puts the paragraph in one `EditText`
 * (`ARTEFACT LANE ONE`); keys typed with `browser.keys` append to it (three input methods all worked); `Done`; `Save as`, then the
 * row `Word document (.DOCX)`, which writes `<title> (1).docx` to Downloads (the source has the same name, so the system numbers it).
 * PLAN CORRECTION (docs/plans/2026-12-06-p3-af-lane1.md): a file picked from Recent is read-only for the app, so "the file" whose
 * text changed is that saved copy; the picked file must stay byte-identical. The oracle is applied to the copy, on the host:
 * `checkZip` valid, `word/document.xml` holds both the original text and the typed text.
 *
 * Wait limits (seconds): placing 10, picker route 34, Edit PDF 6, field 6, typed text 6, Done 6, Save as 6, row 6, the saved file 15 = 95, reset 20 = 115.
 */
const LIMITS: PickerLimits = { create: 6_000, openFile: 6_000, picker: 8_000, recent: 6_000, back: 8_000 };
const caseId = "P3-AF-SMOKE-002";
const ORIGINAL = "ARTEFACT LANE ONE";
const TYPED = "p3afedited";

describe(`${caseId} edit text in a DOCX and save it`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);

  before(async () => {
    await c.boot();
  });

  afterEach(async () => {
    await c.resetToHome(10_000, 10_000);
  });

  after(async () => {
    await c.leakCheck();
  });

  it(`${caseId} the saved DOCX is a valid zip and holds the typed text, and the picked file is unchanged`, async () => {
    const name = sentinelName(prefix, "edit.docx");
    const path = `${DOWNLOAD_DIR}/${name}`;
    try {
      await c.clearLogs();
      await placeBytes(name, buildDocx([ORIGINAL]), deviceSh, 10_000);
      const sourceHash = await deviceSha256(path);
      assert.notEqual(sourceHash, undefined, "the picked file is missing before the open");
      await openThroughPicker(browser, c.app, c.common, name, LIMITS);
      await tapByName("Edit PDF", 6_000);
      await tapPageCanvas(c.log);
      await waitReady(
        browser,
        async () => {
          const texts = await editTexts();
          return texts.length === 1 && texts[0]?.includes(ORIGINAL) === true ? true : false;
        },
        { what: "the paragraph in one edit field", timeoutMs: 6_000 },
      );
      await browser.keys(TYPED.split(""));
      const typed = await waitReady(
        browser,
        async () => {
          const texts = await editTexts();
          return texts.length === 1 && texts[0]?.includes(TYPED) === true ? texts : false;
        },
        { what: "the typed text in the one edit field", timeoutMs: 6_000 },
      );
      c.log(`${caseId}: the edit field now reads ${typed.join(" | ")}`);
      await tapByName("Done", 6_000);
      await tapByName("Save as", 6_000);
      await tapByName("Word document (.DOCX)", 6_000);
      const saved = await waitReady(
        browser,
        async () =>
          (await listQaOwned(deviceSh, DOWNLOAD_DIR, prefix)).find((f) => f.endsWith(".docx") && f !== name) ?? false,
        { what: "the saved DOCX in Downloads", timeoutMs: 15_000 },
      );
      c.log(`${caseId}: Save as wrote ${saved}`);
      const bytes = await pullBytes(`${DOWNLOAD_DIR}/${saved}`);
      const zip = checkZip(bytes);
      assert.equal(zip.valid, true, `the saved file is not a valid zip: ${zip.reason}`);
      assert.equal(docxHasText(bytes, ORIGINAL), true, "the saved DOCX lost the original text");
      assert.equal(docxHasText(bytes, TYPED), true, "the saved DOCX does not hold the typed text");
      assert.equal(await deviceSha256(path), sourceHash, "the picked file changed");
      await c.assertHealthy("smoke-002");
    } catch (error) {
      await c.evidence("smoke-002").catch(() => undefined);
      throw error;
    } finally {
      await c.cleanup(caseId, prefix);
    }
  });
});
