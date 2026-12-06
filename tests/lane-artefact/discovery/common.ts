import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { DOWNLOAD_DIR, placeBytes } from "../../../src/mobile/artefact/files.js";
import { diffSnapshots, snapshot, type MediaRow } from "../../../src/mobile/artefact/mediastore.js";
import { visibleNames } from "../../../src/mobile/artefact/nodes.js";
import { byDescription, byText } from "../../../src/mobile/artefact/nodes.js";
import { openThroughPicker, relaunchWithoutClearing } from "../../../src/mobile/artefact/open.js";
import { editFields, largestInnerNode, parseBounds } from "../../../src/mobile/artefact/probe-nodes.js";
import { pidOf, signatureCommand } from "../../../src/mobile/artefact/process-death.js";
import { AF, AF_HANDLERS } from "../../../src/mobile/artefact/screens.js";
import { currentRunId, sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { launchFresh } from "../../../src/mobile/device.js";
import { readAppIdentity, type AppIdentity } from "../../../src/mobile/pins.js";
import { settle } from "../../../src/mobile/settle.js";
import { SmokeRun } from "../../../src/mobile/smoke-run.js";
import { shell } from "../../../src/oracles/adb.js";

/**
 * The temporary third lane-1 discovery harness (docs/plans/2026-12-06-p3-af-lane1.md, "Third discovery"): typing in the DOCX editor, Save as and Save a copy, a writable picked file, the 8 MiB control, process death.
 * It records and never asserts. Controls are found by text or content description, NOT by the clickable flag (the first
 * discovery looked only at clickable nodes and never entered an editor; Compose labels are not flagged). Removed in its own
 * commit once the plan has the answers.
 */
export class D2 {
  readonly run = new SmokeRun("artefact");
  readonly app: AppIdentity = readAppIdentity(process.cwd(), "artefact");
  readonly runId = currentRunId();
  readonly prefix = sentinelPrefix(this.runId, "P3-AF-DISC2");
  readonly started = Date.now();
  readonly dir = join(process.cwd(), "artifacts", "artefact", "discovery");
  readonly records: Record<string, unknown>[] = [];
  readonly docs = `/data/data/${this.app.appPackage}/files/Documents/`;
  readonly created = `/data/data/${this.app.appPackage}/files/Created/`;
  private snaps = 0;

  constructor(
    readonly suite: string,
    private readonly budgetSeconds = 600,
  ) {
    mkdirSync(this.dir, { recursive: true });
  }

  readonly log = (line: string): void => {
    this.run.log(line);
  };
  readonly common = { handlers: this.run.watch(AF_HANDLERS), log: this.log };

  elapsed = (): number => Math.round((Date.now() - this.started) / 1000);

  hasBudget(what: string): boolean {
    if (this.elapsed() < this.budgetSeconds) return true;
    this.log(`skipped (suite budget ${String(this.budgetSeconds)} s used): ${what}`);
    return false;
  }

  save(): void {
    writeFileSync(join(this.dir, `${this.suite}-records.json`), `${JSON.stringify(this.records, null, 2)}\n`, "utf8");
  }

  json(name: string, data: unknown): void {
    writeFileSync(join(this.dir, `${this.suite}-${name}.json`), `${JSON.stringify(data, null, 2)}\n`, "utf8");
  }

  async probe<T>(name: string, work: () => Promise<T>): Promise<T | undefined> {
    this.log(`probe: ${name} (t=${String(this.elapsed())} s)`);
    try {
      return await work();
    } catch (error) {
      this.log(`probe ${name}: ERROR ${error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? "") : "error"}`);
      this.records.push({
        probe: name,
        error: error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? "") : "error",
      });
      return undefined;
    } finally {
      this.save();
    }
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
  }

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

  /** Places a sentinel-named file and opens it through the picker; returns its name and device path. */
  async open(suffix: string, bytes: Buffer): Promise<{ name: string; path: string }> {
    const name = sentinelName(this.prefix, suffix);
    await placeBytes(name, bytes);
    await openThroughPicker(browser, this.app, this.common, name);
    await browser.pause(3000);
    return { name, path: `${DOWNLOAD_DIR}/${name}` };
  }

  /** Taps the first node whose text, else content description, is exactly `name`. No clickable flag, no index in a selector. */
  async tap(name: string): Promise<boolean> {
    for (const selector of [byText(name), byDescription(name)]) {
      const found = await browser.$$(selector);
      if (found.length > 0 && found[0] !== undefined) {
        await found[0].click();
        return true;
      }
    }
    return false;
  }

  /** Taps the centre of the largest inner node (the page canvas). A recorded deviation: a gesture anchored to a found bounds. */
  async tapPage(): Promise<string> {
    const anchor = largestInnerNode(await browser.getPageSource(), 320 * 640);
    const b = anchor === undefined ? undefined : parseBounds(anchor.bounds);
    if (b === undefined) return "no anchor";
    await browser.execute("mobile: clickGesture", {
      x: Math.round((b.left + b.right) / 2),
      y: Math.round((b.top + b.bottom) / 2),
    });
    return `anchor ${anchor?.bounds ?? ""}`;
  }

  async typeInFirstField(text: string): Promise<string> {
    const fields = await browser.$$("android.widget.EditText");
    if (fields.length === 0 || fields[0] === undefined) return "no EditText";
    await fields[0].setValue(text);
    return `typed into 1 of ${String(fields.length)} EditText`;
  }

  /** Names (text and descriptions, clickable or not), the foreground package and the edit-field count, plus a dump. */
  async look(label: string): Promise<Record<string, unknown>> {
    this.snaps++;
    await this.run.snapshot(browser, `${this.suite}-${String(this.snaps).padStart(2, "0")}-${label}`);
    const xml = await browser.getPageSource();
    const record = {
      label,
      t: this.elapsed(),
      pkg: await browser.getCurrentPackage(),
      fields: editFields(xml).length,
      names: visibleNames(xml),
    };
    this.records.push(record);
    return record;
  }

  /**
   * The write-back facts: the picked file (size and digest prefix), every file under the app's files folder (name, size,
   * digest prefix), the QA files in Downloads including hidden pending ones, and the MediaStore rows added since `before`.
   * Names, sizes and digest prefixes only.
   */
  async state(label: string, path: string, before: Map<string, MediaRow>): Promise<void> {
    const source = await deviceSh(signatureCommand([path]));
    const files = await deviceSh(
      `find /data/data/${this.app.appPackage}/files -type f -exec sh -c 'for f; do echo "$f $(stat -c %s "$f") $(sha256sum "$f" | cut -c1-16)"; done' sh {} + 2>/dev/null; echo`,
    );
    const downloads = await deviceSh(`ls -laA ${DOWNLOAD_DIR} 2>/dev/null | grep -i "p3af" ; echo`);
    const diff = diffSnapshots(before, await snapshot(deviceSh));
    this.records.push({
      state: label,
      t: this.elapsed(),
      source: source.trim(),
      files: files.trim().split("\n"),
      downloads: downloads.trim().split("\n"),
      mediaAdded: diff.added,
      mediaChanged: diff.changed,
    });
    this.save();
  }

  async alive(): Promise<boolean> {
    return (await pidOf(deviceSh, this.app.appPackage)) !== undefined;
  }
}
