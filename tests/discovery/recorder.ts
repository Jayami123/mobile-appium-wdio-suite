import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Evidence } from "../../src/fixtures/evidence.js";
import { captureFailure } from "../../src/mobile/capture.js";
import { isNotReadyError } from "../../src/mobile/errors.js";
import { waitReady } from "../../src/mobile/ready.js";

/**
 * TEMPORARY discovery support (Phase 2 only; removed before the PR is marked ready). Records screens and keeps going.
 * Nothing here asserts.
 */
export class Recorder {
  readonly dir: string;
  private readonly evidence: Evidence;
  private readonly results: { step: string; ok: boolean; detail: string }[] = [];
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

  async step(browser: WebdriverIO.Browser, name: string, body: () => Promise<string | undefined>): Promise<void> {
    this.log(`step: ${name}`);
    try {
      const detail = (await body()) ?? "";
      this.results.push({ step: name, ok: true, detail });
    } catch (error) {
      this.results.push({ step: name, ok: false, detail: firstLine(error) });
      this.log(`step failed: ${name}: ${firstLine(error)}`);
      if (isNotReadyError(error)) this.log("the failure is a root-node stall");
      await captureFailure(join(this.dir, `failure-${name}`), { pageSource: async () => browser.getPageSource() });
    }
  }

  finish(): void {
    writeFileSync(join(this.dir, "results.json"), JSON.stringify(this.results, null, 2), "utf8");
    for (const r of this.results) this.log(`result: ${r.ok ? "ok  " : "FAIL"} ${r.step} ${r.detail}`);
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
