import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { buildDocxBomb, buildManyPagesPdf } from "../../../src/fixtures/artefact-hostile.js";
import { DOWNLOAD_DIR, deviceSha256, placeBytes } from "../../../src/mobile/artefact/files.js";
import { describeOutcome } from "../../../src/mobile/artefact/outcome.js";
import { openThroughPicker, type PickerLimits } from "../../../src/mobile/artefact/open.js";
import { sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { adb } from "../../../src/oracles/adb.js";
import { CaseRun } from "./support.js";

/**
 * P3-AF-FILE-002: a document with a huge page count and highly compressed OOXML (zip-bomb-like). The plan's oracle: it
 * opens within a bounded time or refuses; the process stays alive; no out-of-memory kill in logcat.
 *
 * Observed first in run 47577404859 (artifact p3-af-l1-af-l1-d3, `d3b-big-files.json`): a 5,000-page PDF (788,255 bytes)
 * opened to "Page 1 of 5000" in about 6 s with the process alive; a DOCX of 228,783 bytes that inflates to 64 MiB left the
 * app's window within about 9 s, and the process was gone when it was checked. That run kept no logcat for the death, so
 * the cause is not known: this spec takes the log at once. A 16 MiB inflation is the control between the two.
 *
 * Wait limits per case (seconds): placing 10, picker route 48 (limits below), outcome 25, reset 30 = 113. Per suite: the boot
 * hook 150 plus three cases at 113 = 489, at or below 720.
 */
const LIMITS: PickerLimits = { create: 8_000, openFile: 8_000, picker: 12_000, recent: 8_000, back: 12_000 };
const caseId = "P3-AF-FILE-002";

describe(`${caseId} big files: a huge page count and compressed OOXML`, () => {
  const c = new CaseRun();

  before(async () => {
    await c.boot();
  });

  afterEach(async () => {
    await c.resetToHome();
  });

  after(async () => {
    await c.leakCheck();
  });

  const cases = [
    { label: "pdf-5000-pages", file: "pages.pdf", make: () => buildManyPagesPdf(5000), marker: ["Page 1 of 5000"] },
    { label: "docx-bomb-16MiB", file: "bomb16.docx", make: () => buildDocxBomb(16 * 1024 * 1024), marker: [] },
    { label: "docx-bomb-64MiB", file: "bomb64.docx", make: () => buildDocxBomb(64 * 1024 * 1024), marker: [] },
  ] as const;

  for (const item of cases) {
    it(`${caseId} ${item.label}: opens within a bounded time or refuses, process alive, no out-of-memory kill`, async () => {
      const prefix = sentinelPrefix(c.runId, caseId);
      const name = sentinelName(prefix, item.file);
      const title = name.replace(/\.[^.]+$/, "");
      try {
        await adb(["logcat", "-c"]);
        const bytes = item.make();
        const placed = await placeBytes(name, bytes, deviceSh, 10_000);
        assert.equal(placed.listed, true, `${name} was not listed by MediaStore`);
        const before = await deviceSha256(`${DOWNLOAD_DIR}/${name}`);
        const started = Date.now();
        await openThroughPicker(browser, c.app, c.common, name, LIMITS);
        const outcome = await c.waitOutcome(title, 25_000, item.marker);
        const seconds = ((Date.now() - started) / 1000).toFixed(1);
        c.log(
          `${caseId} ${item.label}: ${String(bytes.length)} bytes, ${outcome.kind === "died" ? "the app process died" : describeOutcome(outcome)} after ${seconds} s`,
        );
        if (outcome.kind === "died") throw new Error(`the app process died while opening ${item.label} (${seconds} s)`);
        assert.notEqual(
          outcome.kind,
          "none",
          `neither the viewer nor a known refusal within 25 s (${seconds} s so far)`,
        );
        assert.equal(await deviceSha256(`${DOWNLOAD_DIR}/${name}`), before, "the source file changed");
        await c.assertHealthy(item.label);
      } catch (error) {
        await c.evidence(item.label).catch(() => undefined);
        throw error;
      } finally {
        await c.cleanup(caseId, prefix);
      }
    });
  }
});
