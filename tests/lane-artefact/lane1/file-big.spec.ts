import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { buildDocxBomb, buildManyPagesPdf } from "../../../src/fixtures/artefact-hostile.js";
import { DOWNLOAD_DIR, deviceSha256, placeBytes } from "../../../src/mobile/artefact/files.js";
import { expectDefect } from "../../../src/mobile/artefact/known-bug.js";
import { describeOutcome, type Outcome } from "../../../src/mobile/artefact/outcome.js";
import { openThroughPicker, type PickerLimits } from "../../../src/mobile/artefact/open.js";
import { pidOf } from "../../../src/mobile/artefact/process-death.js";
import { survivalFailure } from "../../../src/mobile/artefact/survival.js";
import { sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { CaseRun } from "./support.js";

/**
 * P3-AF-FILE-002: a document with a huge page count and highly compressed OOXML (zip-bomb-like). The plan's oracle: it
 * opens within a bounded time or refuses; the process stays alive; no out-of-memory kill in logcat.
 *
 * Observed (first, then pinned): a 5,000-page PDF (788,255 bytes) opens to "Page 1 of 5000" in about 5 s (runs 47577404859,
 * 47578704451, 47579279909). A DOCX of 57,922 bytes that inflates to 16 MiB opens to "Page 1 of 7804" but only after about 25 to 31 s
 * (the clock starts before the picker route): viewer at 27.9 s (run 47612285793); still loading at 28.4 s (run 47579279909,
 * `run/fail-docx-bomb-16MiB.png`: home with a loading indicator); up in the capture taken within about 2 s after 28.9 s (run
 * 47578704451); 25.9, 24.8 and 24.0 s after the picker returned in three opens of one run (47612285793, discovery e3a). Worst
 * measured about 31 s; the bound is 55 s (the worst plus 24 s of margin, about 77 %). It is a test assertion bound, not a CI timeout. A DOCX of 228,783 bytes that inflates to 64 MiB (the
 * part is exactly 67,108,864 bytes) takes the app's process down 9 to 13 s after the open, three runs of three: the events
 * buffer of run 47579279909 shows `am_low_memory`, an lmkd `killinfo` for the app at oom_score_adj 0 with kill reason 3, then
 * `am_proc_died` for the app (docs/findings/P3-AF-BUG-001-docx-inflation-memory-kill.md). That case is split: the guard test
 * keeps the setup and every other assertion and passes; the known-bug test holds only the labelled assertion (process alive,
 * no out-of-memory kill) and is wrapped in `expectDefect` (an `expectedDefect` marker, src/mobile/artefact/known-bug.ts).
 *
 * Wait limits per case (seconds): placing 10, picker route 34 (limits below), outcome 25 (pages, guard, known bug) or 55 (16
 * MiB), reset 20 (10 + 10): 89 and 119. Per suite: the boot hook 150, plus 89 + 119 + 89 + 89 = 386, total 536.
 */
const LIMITS: PickerLimits = { create: 6_000, openFile: 6_000, picker: 8_000, recent: 6_000, back: 8_000 };
const caseId = "P3-AF-FILE-002";
const BUG = "P3-AF-BUG-001";
const BUG_EVIDENCE =
  "runs 47577404859, 47578704451, 47579279909 (died 3 of 3); cause (lmkd killinfo, am_proc_died) in the events buffer of 47579279909";

describe(`${caseId} big files: a huge page count and compressed OOXML`, () => {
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

  /** Places the file, opens it through the picker, and returns what happened. Cleans up the file in every case. */
  async function open(
    file: string,
    make: () => Buffer,
    limitMs: number,
    run: (
      outcome: Outcome | { kind: "died" },
      seconds: string,
      path: string,
      before: string | undefined,
      pids: readonly number[],
    ) => Promise<void>,
  ): Promise<void> {
    const name = sentinelName(prefix, file);
    const title = name.replace(/\.[^.]+$/, "");
    const path = `${DOWNLOAD_DIR}/${name}`;
    try {
      await c.clearLogs();
      const bytes = make();
      const placed = await placeBytes(name, bytes, deviceSh, 10_000);
      assert.equal(placed.listed, true, `${name} was not listed by MediaStore`);
      const before = await deviceSha256(path);
      const started = Date.now();
      await openThroughPicker(browser, c.app, c.common, name, LIMITS);
      const first = await pidOf(deviceSh, c.app.appPackage);
      const outcome = await c.waitOutcome(title, limitMs);
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      c.log(
        `${caseId} ${file}: ${String(bytes.length)} bytes, ${outcome.kind === "died" ? "the app process died" : describeOutcome(outcome)} after ${seconds} s`,
      );
      await run(outcome, seconds, path, before, first === undefined ? [] : [first]);
    } catch (error) {
      await c.evidence(file.replace(/\.[^.]+$/, "")).catch(() => undefined);
      throw error;
    } finally {
      await c.cleanup(caseId, prefix);
    }
  }

  it(`${caseId} pdf-5000-pages: opens within a bounded time, process alive, no out-of-memory kill`, async () => {
    await open(
      "pages.pdf",
      () => buildManyPagesPdf(5000),
      25_000,
      async (outcome, seconds, path, before) => {
        if (outcome.kind === "died") throw new Error(`the app process died while opening 5000 pages (${seconds} s)`);
        assert.equal(outcome.kind, "viewer", `no viewer within 25 s (${seconds} s so far)`);
        assert.equal(await deviceSha256(path), before, "the source file changed");
        await c.assertHealthy("pdf-5000-pages");
      },
    );
  });

  it(`${caseId} docx-bomb-16MiB: opens within a bounded time (55 s), process alive, no out-of-memory kill`, async () => {
    await open(
      "bomb16.docx",
      () => buildDocxBomb(16 * 1024 * 1024),
      55_000,
      async (outcome, seconds, path, before) => {
        if (outcome.kind === "died")
          throw new Error(`the app process died while opening the 16 MiB inflation (${seconds} s)`);
        assert.equal(
          outcome.kind,
          "viewer",
          `neither the viewer nor a known refusal within 55 s (${seconds} s so far)`,
        );
        assert.equal(await deviceSha256(path), before, "the source file changed");
        await c.assertHealthy("docx-bomb-16MiB");
      },
    );
  });

  it(`${caseId} docx-bomb-64MiB guard: the file is handed over through the picker and left untouched`, async () => {
    await open(
      "bomb64g.docx",
      () => buildDocxBomb(64 * 1024 * 1024),
      25_000,
      async (_outcome, _seconds, path, before) => {
        // Whatever the app does with it, the source file is not changed. The outcome is logged, and judged in the next test.
        await c.saveLogcat("docx-bomb-64MiB-guard");
        assert.equal(await deviceSha256(path), before, "the source file changed");
      },
    );
  });

  it(`${caseId} docx-bomb-64MiB known bug ${BUG}: process alive and no out-of-memory kill (expected to fail while the bug exists)`, async () => {
    await open(
      "bomb64k.docx",
      () => buildDocxBomb(64 * 1024 * 1024),
      25_000,
      async (outcome, seconds, _path, _before, pids) => {
        await expectDefect(
          BUG,
          BUG_EVIDENCE,
          async () => {
            const log = await c.saveLogcat("docx-bomb-64MiB-known-bug");
            const reason = survivalFailure({
              outcomeDied: outcome.kind === "died",
              alive: (await pidOf(deviceSh, c.app.appPackage)) !== undefined,
              log,
              appPackage: c.app.appPackage,
              pids,
            });
            if (reason !== undefined) throw new Error(`${reason} (${seconds} s)`);
          },
          c.log,
        );
      },
    );
  });
});
