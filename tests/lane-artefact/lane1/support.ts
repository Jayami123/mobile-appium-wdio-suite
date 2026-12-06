import { strict as assert } from "node:assert";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { buildValid, hostileVariant, type Format, type HostileKind } from "../../../src/fixtures/artefact-hostile.js";
import { canvasRestoreUnderflow, classifyDeath, diedFromLog } from "../../../src/mobile/artefact/death.js";
import { DOWNLOAD_DIR, deviceSha256, freeBytes, placeBytes } from "../../../src/mobile/artefact/files.js";
import { classifyLogcat } from "../../../src/mobile/artefact/logcat.js";
import {
  classifyOutcome,
  describeOutcome,
  EXPECTED,
  matchesExpected,
  type Outcome,
} from "../../../src/mobile/artefact/outcome.js";
import { openThroughPicker, relaunchWithoutClearing } from "../../../src/mobile/artefact/open.js";
import { pidOf } from "../../../src/mobile/artefact/process-death.js";
import { AF, AF_HANDLERS } from "../../../src/mobile/artefact/screens.js";
import {
  cleanupFiles,
  currentRunId,
  listQaOwned,
  sentinelName,
  sentinelPrefix,
  CleanupError,
} from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { launchFresh } from "../../../src/mobile/device.js";
import { readAppIdentity } from "../../../src/mobile/pins.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { settle } from "../../../src/mobile/settle.js";
import { SmokeRun } from "../../../src/mobile/smoke-run.js";
import { adb, dumpLogcat, screenshot, shell } from "../../../src/oracles/adb.js";

/**
 * Shared pieces of the lane-1 case specs (docs/plans/2026-12-06-p3-af-lane1.md). One `CaseRun` per describe. Every wait
 * goes through `waitReady` or `settle` with an explicit limit; the limits of each helper are in its comment so that each
 * spec can add up its case (rule: at most 120 s per case, 720 s per suite).
 */
export class CaseRun {
  readonly run = new SmokeRun("artefact");
  readonly app = readAppIdentity(process.cwd(), "artefact");
  readonly runId = currentRunId();
  readonly log = (line: string): void => {
    this.run.log(line);
  };
  readonly common = { handlers: this.run.watch(AF_HANDLERS), log: this.log };

  /** Clears every log buffer, the events buffer included (`logcat -c` alone leaves it, and an earlier force-stop is in it). */
  async clearLogs(): Promise<void> {
    await adb(["logcat", "-b", "all", "-c"]);
  }

  /** Fresh install state and the first-run overlay cleared. Limits: launch 90, overlays 60 = 150 s (a hook, once). */
  async boot(): Promise<void> {
    await launchFresh(browser, this.app, this.log);
    await settle(browser, {
      ...this.common,
      what: "first-run overlays",
      target: AF.create,
      quietMs: 4000,
      timeoutMs: 90_000,
    });
  }

  /** Force-stop, start again without clearing data, wait for the Create button. Limits: foreground 15, home 15 = 30 s. */
  async resetToHome(foregroundMs = 15_000, homeMs = 15_000): Promise<void> {
    await shell(`am force-stop ${this.app.appPackage}`);
    await relaunchWithoutClearing(browser, this.app, this.log, foregroundMs);
    await settle(browser, {
      ...this.common,
      what: "home after relaunch",
      target: AF.create,
      quietMs: 1000,
      timeoutMs: homeMs,
    });
  }

  /**
   * Polls one page source per second until the viewer or a known error text shows, or the app process is gone, or
   * `limitMs` passes (then the outcome is `none`). Limit: `limitMs`.
   */
  async waitOutcome(
    title: string,
    limitMs: number,
    extraMarkers: readonly string[] = [],
  ): Promise<Outcome | { kind: "died" }> {
    try {
      return await waitReady(
        browser,
        async () => {
          if ((await pidOf(deviceSh, this.app.appPackage)) === undefined) return { kind: "died" as const };
          const outcome = classifyOutcome(await browser.getPageSource(), title, extraMarkers);
          return outcome.kind === "none" ? false : outcome;
        },
        { what: `outcome of ${title}`, timeoutMs: limitMs },
      );
    } catch (error) {
      if (error instanceof Error && /not ready within/.test(error.message)) return { kind: "none" };
      throw error;
    }
  }

  /**
   * Saves the tail of the main log, and the whole crash and events buffers, next to the other run files (names and log
   * text only). The Appium page-source polling floods the main buffer (about 400 lines of "child nodes" in a few seconds, run
   * 47578704451), so a process death can have left it before the dump; the crash and events buffers are not flooded. The
   * returned text is all three, for the classifiers. `lines` and `bufferLines` keep the tail of each; pass a huge number for the whole log.
   */
  async saveLogcat(label: string, lines = 500, bufferLines = 1500): Promise<string> {
    const safe = label.replace(/[^A-Za-z0-9-]+/g, "-");
    const dir = join(process.cwd(), "artifacts", "artefact", "run");
    const main = (await dumpLogcat()).toString("utf8");
    writeFileSync(join(dir, `logcat-${safe}.txt`), main.split("\n").slice(-lines).join("\n"));
    let rest = "";
    try {
      rest = (await adb(["logcat", "-b", "crash", "-b", "events", "-d"])).toString("utf8");
      writeFileSync(join(dir, `events-crash-${safe}.txt`), rest.split("\n").slice(-bufferLines).join("\n"));
    } catch {
      this.log(`logcat ${label}: crash and events buffers not available`);
    }
    return `${main}\n${rest}`;
  }

  /**
   * For the intermittent Canvas.restore crash (run 47615716393, kept unlabelled): saves the WHOLE main log and the WHOLE crash and events
   * buffers and says in the log when its signature is present. The failure that called this stays a failure; nothing is retried.
   */
  async keepCrashEvidence(caseId: string, label: string): Promise<void> {
    const full = await this.saveLogcat(`${label}-full`, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER).catch(
      () => "",
    );
    if (canvasRestoreUnderflow(full, this.app.appPackage)) {
      this.log(
        `${caseId}: CRASH SIGNATURE PRESENT: Canvas.restore underflow (IllegalStateException: Underflow in restore - more restores than saves), the flaky suspected product bug first seen in run 47615716393; buffers saved as logcat-${label}-full.txt and events-crash-${label}-full.txt`,
      );
    }
  }

  /**
   * Failure evidence taken before any reset: page source, screenshot and logcat. No wait: a source or screenshot that
   * cannot be taken is skipped, and nothing here changes the verdict.
   */
  async evidence(label: string): Promise<void> {
    const base = join(process.cwd(), "artifacts", "artefact", "run", `fail-${label.replace(/[^A-Za-z0-9-]+/g, "-")}`);
    try {
      writeFileSync(`${base}.xml`, await browser.getPageSource(), "utf8");
    } catch {
      this.log(`evidence ${label}: page source not available`);
    }
    try {
      writeFileSync(`${base}.png`, await screenshot());
    } catch {
      this.log(`evidence ${label}: screenshot not available`);
    }
    await this.saveLogcat(label);
  }

  /** The app process is alive and its log shows no crash, ANR or death. Never retried. */
  async assertHealthy(label: string): Promise<void> {
    const log = await this.saveLogcat(label);
    const crash = classifyLogcat(log, this.app.appPackage);
    const death = classifyDeath(log, this.app.appPackage);
    assert.equal(crash.crash, false, `crash in logcat: ${crash.lines.join(" | ")}`);
    assert.equal(crash.anr, false, `ANR in logcat: ${crash.lines.join(" | ")}`);
    assert.equal(diedFromLog(death), false, `the log names a process death: ${death.lines.join(" | ")}`);
    assert.notEqual(await pidOf(deviceSh, this.app.appPackage), undefined, "the app process is not alive");
  }

  /** Removes this case's files and fails on any QA-owned file left. */
  async cleanup(caseId: string, prefix: string): Promise<void> {
    await cleanupFiles(deviceSh, caseId, [DOWNLOAD_DIR], prefix);
  }

  /**
   * The suite-level leak check: after every case has removed its own files, no QA-owned file of any run is left. A
   * leftover is removed and reported as a labelled failure.
   */
  async leakCheck(): Promise<void> {
    const left = await listQaOwned(deviceSh, DOWNLOAD_DIR);
    if (left.length === 0) return;
    await cleanupFiles(deviceSh, "leak-check", [DOWNLOAD_DIR]);
    throw new CleanupError("leak-check", `QA-owned files were left behind: ${left.join(", ")}`);
  }
}

export type Kind = "valid" | HostileKind;

/** The bytes and file-name suffix of one picker variant. Throws when a hostile variant cannot be built (no silent skip). */
export function variantBytes(format: Format, kind: Kind, free: number | undefined): { bytes: Buffer; suffix: string } {
  if (kind === "valid") return { bytes: buildValid(format), suffix: `valid.${format}` };
  const variant = hostileVariant(format, kind, free ?? 0);
  if (variant === undefined)
    throw new Error(`${format} ${kind}: no variant can be built (free space ${String(free)} bytes)`);
  return { bytes: variant.bytes, suffix: variant.suffix };
}

/**
 * One picker variant of P3-AF-FILE-001: place, open through the picker, wait for the outcome, then assert the pinned
 * outcome (EXPECTED, run 47577404859), the source hash unchanged, and a healthy process. Wait limits of the case
 * (seconds): placing 10, picker route 54 (`PICKER_LIMITS`), outcome 12, and the reset that follows in `afterEach` 30 = 106.
 */
export async function runPickerVariant(
  c: CaseRun,
  caseId: string,
  format: Format,
  kind: Kind,
  free: number | undefined,
): Promise<void> {
  const prefix = sentinelPrefix(c.runId, caseId);
  const { bytes, suffix } = variantBytes(format, kind, free);
  const name = sentinelName(prefix, suffix);
  const title = name.replace(/\.[^.]+$/, "");
  try {
    await c.clearLogs();
    const placed = await placeBytes(name, bytes, deviceSh, 10_000);
    assert.equal(placed.listed, true, `${name} was not listed by MediaStore`);
    const before = await deviceSha256(placed.path);
    assert.notEqual(before, undefined, "the source file is missing before the open");
    await openThroughPicker(browser, c.app, c.common, name);
    const outcome = await c.waitOutcome(title, 12_000);
    c.log(
      `${caseId} ${format} ${kind}: ${outcome.kind === "died" ? "the app process died" : describeOutcome(outcome)}`,
    );
    if (outcome.kind === "died") throw new Error("the app process died while opening the file");
    const expected = EXPECTED[format][kind];
    assert.equal(
      matchesExpected(outcome, expected),
      true,
      `expected ${expected.kind === "viewer" ? "the viewer" : `the error "${expected.contains}"`}, saw ${describeOutcome(outcome)}`,
    );
    assert.equal(await deviceSha256(placed.path), before, "the source file changed");
    await c.assertHealthy(`${format}-${kind}`);
  } catch (error) {
    await c.evidence(`${format}-${kind}`).catch(() => undefined);
    throw error;
  } finally {
    await c.cleanup(caseId, prefix);
  }
}

export { freeBytes };
export const KINDS: readonly Kind[] = ["valid", "truncated", "zero-byte", "wrong-type", "oversized"];
