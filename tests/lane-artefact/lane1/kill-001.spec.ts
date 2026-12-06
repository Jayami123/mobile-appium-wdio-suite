import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { checkPdf } from "../../../src/fixtures/artefact-pdf-check.js";
import { buildDocx } from "../../../src/fixtures/artefact-ooxml.js";
import { DOWNLOAD_DIR, deviceSha256, placeBytes, pullBytes } from "../../../src/mobile/artefact/files.js";
import { openThroughPicker, type PickerLimits } from "../../../src/mobile/artefact/open.js";
import {
  classifyKillWindow,
  killApp,
  pidOf,
  sampleSignature,
  type Sample,
} from "../../../src/mobile/artefact/process-death.js";
import { qaBase, sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { waitForName } from "./edit-support.js";
import { CaseRun } from "./support.js";

/**
 * P3-AF-KILL-001: kill the process while a document is being written back. PLAN CORRECTION (docs/plans/2026-12-06-p3-af-lane1.md,
 * third discovery run 47614760435): a file picked from Recent, and one picked through the Downloads root, are both read-only for the
 * app (`File is read-only ... Save a copy`, digest unchanged), so `writeBack` over the picked file (truncate, then write) never runs
 * and there is no write-back to kill. The re-targeted case kills `-9` DURING `Export as PDF`, the write the app does make: the kill
 * is fired by the polled signal, the first change in Downloads after the tap (31 and 33 ms after the tap in discovery g3c; the exported
 * file was complete, 8,031 bytes, in both). Oracle (owner ruling): no truncated or zero-byte output left in Downloads that looks like a
 * valid file (every visible exported PDF must be non-empty and a valid PDF; a hidden `.pending-` copy is recorded), and the source
 * file is unchanged. Whether the kill landed inside the write is classified from the timeline (`classifyKillWindow`) and logged; it
 * is not asserted, because an export this small can finish inside one sample (recorded as a limit of the case, not a pass for the
 * "mid-write" property).
 *
 * Wait limits (seconds): placing 10, picker route 34, the control 8, the first change 8, process gone 6 = 66, reset 20 = 86.
 */
const LIMITS: PickerLimits = { create: 6_000, openFile: 6_000, picker: 8_000, recent: 6_000, back: 8_000 };
const caseId = "P3-AF-KILL-001";

describe(`${caseId} kill during Export as PDF`, () => {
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

  it(`${caseId} no invalid output is left in Downloads and the source is unchanged`, async () => {
    const name = sentinelName(prefix, "kill.docx");
    const path = `${DOWNLOAD_DIR}/${name}`;
    try {
      await c.clearLogs();
      await placeBytes(name, buildDocx(["ARTEFACT LANE ONE"]), deviceSh, 10_000);
      const sourceHash = await deviceSha256(path);
      assert.notEqual(sourceHash, undefined, "the picked file is missing before the open");
      await openThroughPicker(browser, c.app, c.common, name, LIMITS);
      const selector = await waitForName("Export as PDF", 8_000);
      const watch = [`${DOWNLOAD_DIR}/`];
      const first = await sampleSignature(deviceSh, watch);
      const samples: Sample[] = [{ t: Date.now(), sig: first }];
      const control = (await browser.$$(selector))[0];
      if (control === undefined) throw new Error("Export as PDF vanished before the tap");
      await control.click();
      const tapAt = Date.now();
      const killedAt = await waitReady(
        browser,
        async () => {
          const sig = await sampleSignature(deviceSh, watch);
          samples.push({ t: Date.now(), sig });
          return sig === first ? false : killApp(deviceSh, c.app.appPackage, "kill-9");
        },
        { what: "the first change in Downloads after the tap", timeoutMs: 8_000, intervalMs: 20 },
      );
      for (let i = 0; i < 3; i++) samples.push({ t: Date.now(), sig: await sampleSignature(deviceSh, watch) });
      c.log(
        `${caseId}: killed ${String(killedAt - tapAt)} ms after the tap; kill window ${classifyKillWindow(samples, killedAt)} (${String(samples.length)} samples)`,
      );
      await waitReady(browser, async () => (await pidOf(deviceSh, c.app.appPackage)) === undefined || undefined, {
        what: "the process to be gone",
        timeoutMs: 6_000,
      });

      const listing = (await deviceSh(`ls -1A ${DOWNLOAD_DIR}; echo`)).split("\n").map((l) => l.trim());
      const ours = listing.filter((l) => qaBase(l).startsWith(prefix) && l !== name);
      c.log(`${caseId}: Downloads after the kill: ${ours.join(" | ") || "nothing of ours"}`);
      for (const file of ours) {
        const visible = !file.startsWith(".");
        const bytes = await pullBytes(`${DOWNLOAD_DIR}/${file}`).catch(() => Buffer.alloc(0));
        const verdict = checkPdf(bytes);
        c.log(
          `${caseId}: ${file}: ${String(bytes.length)} bytes, ${visible ? "visible" : "hidden"}, ${verdict.valid ? "valid PDF" : `not a valid PDF (${verdict.reason})`}`,
        );
        if (visible && file.toLowerCase().endsWith(".pdf")) {
          assert.ok(bytes.length > 0, `${file} is zero-byte after the kill`);
          assert.equal(verdict.valid, true, `${file} looks like an export but is not a valid PDF: ${verdict.reason}`);
        }
      }
      assert.equal(await deviceSha256(path), sourceHash, "the source file changed");
    } catch (error) {
      await c.evidence("kill-001").catch(() => undefined);
      throw error;
    } finally {
      await c.cleanup(caseId, prefix);
    }
  });
});
