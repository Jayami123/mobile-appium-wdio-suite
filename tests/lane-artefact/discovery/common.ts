import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { classifyLogcat } from "../../../src/mobile/artefact/logcat.js";
import { visibleNames } from "../../../src/mobile/artefact/nodes.js";
import { clickableNames } from "../../../src/mobile/artefact/probe-nodes.js";
import { AF, AF_HANDLERS } from "../../../src/mobile/artefact/screens.js";
import { launchFresh } from "../../../src/mobile/device.js";
import { readAppIdentity, type AppIdentity } from "../../../src/mobile/pins.js";
import { settle } from "../../../src/mobile/settle.js";
import { SmokeRun } from "../../../src/mobile/smoke-run.js";
import { dumpLogcat, shell } from "../../../src/oracles/adb.js";
import { relaunchWithoutClearing } from "../../../src/mobile/artefact/open.js";

/**
 * The temporary lane-1 discovery harness (docs/plans/2026-12-06-p3-af-lane1.md, D11). It records and never asserts: every
 * probe is wrapped, a failure is logged with its first line, and the next probe runs. Removed before the lane's S4a.
 */
export class Discovery {
  readonly run = new SmokeRun("artefact");
  readonly app: AppIdentity = readAppIdentity(process.cwd(), "artefact");
  readonly started = Date.now();
  readonly dir = join(process.cwd(), "artifacts", "artefact", "discovery");
  private snaps = 0;

  constructor(
    private readonly suite: string,
    /** Seconds of the 840 s command cap this suite may use before it stops starting new probes. */
    private readonly budgetSeconds = 640,
  ) {
    mkdirSync(this.dir, { recursive: true });
  }

  readonly log = (line: string): void => {
    this.run.log(line);
  };
  readonly common = { handlers: this.run.watch(AF_HANDLERS), log: this.log };

  elapsed(): number {
    return Math.round((Date.now() - this.started) / 1000);
  }

  /** False once the suite has used its budget: the caller logs the skip and returns. Discovery only. */
  hasBudget(what: string): boolean {
    if (this.elapsed() < this.budgetSeconds) return true;
    this.log(`skipped (suite budget ${String(this.budgetSeconds)} s used): ${what}`);
    return false;
  }

  json(name: string, data: unknown): void {
    writeFileSync(join(this.dir, `${this.suite}-${name}.json`), `${JSON.stringify(data, null, 2)}\n`, "utf8");
  }

  async probe<T>(name: string, work: () => Promise<T>): Promise<T | undefined> {
    this.log(`probe: ${name} (t=${String(this.elapsed())} s)`);
    try {
      const result = await work();
      this.log(`probe ${name}: done`);
      return result;
    } catch (error) {
      this.log(`probe ${name}: ERROR ${error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? "") : "error"}`);
      return undefined;
    }
  }

  async snap(label: string): Promise<void> {
    this.snaps++;
    await this.run.snapshot(browser, `${this.suite}-${String(this.snaps).padStart(2, "0")}-${label}`);
  }

  /** The names on screen right now, from one page-source read. */
  async names(): Promise<{ names: string[]; clickable: string[]; pkg: string }> {
    const xml = await browser.getPageSource();
    return { names: visibleNames(xml), clickable: clickableNames(xml), pkg: await browser.getCurrentPackage() };
  }

  async boot(): Promise<void> {
    await launchFresh(browser, this.app, this.log);
    await settle(browser, {
      ...this.common,
      what: "first-run overlays",
      target: AF.create,
      quietMs: 4000,
      timeoutMs: 90_000,
    });
    await this.snap("home");
  }

  /** Back to the home screen without clearing data: force-stop, relaunch, wait for the Create button. */
  async resetToHome(): Promise<void> {
    await shell(`am force-stop ${this.app.appPackage}`);
    await relaunchWithoutClearing(browser, this.app, this.log);
    await settle(browser, {
      ...this.common,
      what: "home after relaunch",
      target: AF.create,
      quietMs: 1000,
      timeoutMs: 60_000,
    });
  }

  async processState(): Promise<{ alive: boolean; crash: boolean; anr: boolean; lines: readonly string[] }> {
    const pid = (await shell(`pidof ${this.app.appPackage}`)).trim();
    const verdict = classifyLogcat((await dumpLogcat()).toString("utf8"), this.app.appPackage);
    return { alive: /^\d+/.test(pid), crash: verdict.crash, anr: verdict.anr, lines: verdict.lines.slice(0, 5) };
  }
}
