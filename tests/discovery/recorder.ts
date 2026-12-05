import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Evidence } from "../../src/fixtures/evidence.js";
import { captureFailure } from "../../src/mobile/capture.js";
import { isNotReadyError } from "../../src/mobile/errors.js";
import { waitReady } from "../../src/mobile/ready.js";
import type { InterruptHandler } from "../../src/mobile/settle.js";

/** The only words discovery may press on a screen it does not know (owner ruling), tried once each, in this order. */
const DISMISS_WORDS = ["Close", "Not now", "Skip", "Got it", "Maybe later", "OK"] as const;

/** The mocha timeout is 660 s. No new recovery after RECOVER_UNTIL_MS, no new step after STEP_UNTIL_MS. */
const RECOVER_UNTIL_MS = 480_000;
const STEP_UNTIL_MS = 590_000;

interface Overlay {
  readonly order: number;
  readonly step: string;
  readonly id: string;
  readonly closedBy: string;
}

/**
 * TEMPORARY discovery support (Phase 2 only; removed before the PR is marked ready). Records every screen and overlay
 * and keeps going. Nothing here asserts.
 */
export class Recorder {
  readonly dir: string;
  readonly startedMs = Date.now();
  private readonly evidence: Evidence;
  private readonly results: { step: string; ok: boolean; detail: string }[] = [];
  private readonly overlays: Overlay[] = [];
  private current = "start";
  private stalls = 0;

  constructor(lane: string) {
    this.dir = join(process.cwd(), "artifacts", lane);
    this.evidence = new Evidence(join(this.dir, "run"));
  }

  readonly log = (line: string): void => {
    const stamped = `${new Date().toISOString().slice(11, 19)} ${line}`;
    this.evidence.log(line.startsWith("step: ") ? line : stamped);
    console.log(stamped);
  };

  elapsedMs(): number {
    return Date.now() - this.startedMs;
  }

  async snapshot(browser: WebdriverIO.Browser, name: string, source?: string): Promise<void> {
    try {
      const xml =
        source ??
        (await waitReady(browser, async () => browser.getPageSource(), { what: `source ${name}`, timeoutMs: 45_000 }));
      await this.evidence.capture(name, xml);
      this.log(`snapshot ${name}: ${screenNames(xml).join(" | ")}`);
    } catch (error) {
      this.log(`snapshot ${name} failed: ${firstLine(error)}`);
      await this.stall(browser, name);
    }
  }

  /** The adb-only bundle (screenshot, logcat, top, focus) for a moment when the screen cannot be read. At most 3. */
  async stall(browser: WebdriverIO.Browser, name: string): Promise<void> {
    if (this.stalls >= 3) return;
    this.stalls += 1;
    await captureFailure(join(this.dir, `stall-${String(this.stalls)}-${name}`), {
      pageSource: async () => browser.getPageSource(),
    });
    this.log(`stall bundle ${String(this.stalls)} saved (${name})`);
  }

  overlay(id: string, closedBy: string): void {
    const entry = { order: this.overlays.length + 1, step: this.current, id, closedBy };
    this.overlays.push(entry);
    this.log(`overlay ${String(entry.order)} during ${entry.step}: ${id}, closed by ${closedBy}`);
    this.save();
  }

  /** The handler table, with a dump taken and the overlay recorded before each handler acts. */
  watch(handlers: readonly InterruptHandler[]): InterruptHandler[] {
    return handlers.map((handler) => ({
      id: handler.id,
      present: (browser) => handler.present(browser),
      handle: async (browser) => {
        await this.snapshot(browser, `${this.current}-overlay-${handler.id}`);
        await handler.handle(browser);
        this.overlay(handler.id, "its handler");
      },
    }));
  }

  /** One pass over the dismiss words, by exact text or description. Returns the one that changed the screen. */
  async dismiss(browser: WebdriverIO.Browser): Promise<string | undefined> {
    try {
      const before = screenNames(await browser.getPageSource()).join("|");
      for (const word of DISMISS_WORDS) {
        for (const kind of ["text", "description"] as const) {
          const target = browser.$(`android=new UiSelector().${kind}("${word}")`);
          if (!(await target.isExisting())) continue;
          await target.click();
          await sleep(2500);
          if (screenNames(await browser.getPageSource()).join("|") !== before) {
            this.overlay("unknown", `"${word}" (${kind})`);
            return word;
          }
          this.log(`dismiss "${word}" (${kind}): clicked, screen unchanged`);
        }
      }
      this.log("dismiss pass: nothing on the list closed anything");
    } catch (error) {
      this.log(`dismiss pass failed: ${firstLine(error)}`);
    }
    return undefined;
  }

  /**
   * Runs one step and dumps the screen after it. On failure: dump and screenshot named for the step, one dismiss pass,
   * and, only if that closed something, the step again (each new overlay gets its own pass, at most 4). Never throws.
   */
  async step(browser: WebdriverIO.Browser, name: string, body: () => Promise<string>): Promise<void> {
    this.current = name;
    this.log(`step: ${name}`);
    if (this.elapsedMs() > STEP_UNTIL_MS) {
      this.record(name, false, "not run: time budget used");
      return;
    }
    for (let round = 1; ; round += 1) {
      try {
        const detail = await body();
        await sleep(1500);
        await this.snapshot(browser, `${name}-done`);
        this.record(name, true, round === 1 ? detail : `${detail} (after ${String(round - 1)} dismissal(s))`);
        return;
      } catch (error) {
        this.log(`step ${name} round ${String(round)} failed: ${firstLine(error)}`);
        if (isNotReadyError(error)) this.log("the failure is a root-node stall");
        await this.snapshot(browser, `${name}-missing`);
        await captureFailure(join(this.dir, `failure-${name}-${String(round)}`), {
          pageSource: async () => browser.getPageSource(),
        });
        const closed = round <= 4 && this.elapsedMs() < RECOVER_UNTIL_MS ? await this.dismiss(browser) : undefined;
        if (closed === undefined) {
          this.record(name, false, firstLine(error));
          return;
        }
      }
    }
  }

  finish(): void {
    this.save();
    for (const r of this.results) this.log(`result: ${r.ok ? "ok  " : "FAIL"} ${r.step} ${r.detail}`);
    for (const o of this.overlays) this.log(`overlay list: ${String(o.order)}. ${o.id} (${o.step}) ${o.closedBy}`);
  }

  private record(step: string, ok: boolean, detail: string): void {
    this.results.push({ step, ok, detail });
    this.log(`step ${step}: ${ok ? "ok" : "FAIL"} ${detail}`);
    this.save();
  }

  /** Written after every change, so a run cut short by a timeout still leaves its record. */
  private save(): void {
    writeFileSync(join(this.dir, "results.json"), JSON.stringify(this.results, null, 2), "utf8");
    writeFileSync(join(this.dir, "overlays.json"), JSON.stringify(this.overlays, null, 2), "utf8");
  }
}

export function firstLine(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).split("\n")[0] ?? "";
}

/** Resource ids and visible names in a page source, for the log line and for spotting a changed screen. */
export function screenNames(xml: string): string[] {
  const found = [...xml.matchAll(/ (resource-id|text|content-desc)="([^"]+)"/g)].map((m) =>
    m[1] === "resource-id" ? `#${m[2] ?? ""}` : (m[2] ?? "").slice(0, 60),
  );
  return [...new Set(found)].filter((name) => !name.startsWith("#android:id/"));
}

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
