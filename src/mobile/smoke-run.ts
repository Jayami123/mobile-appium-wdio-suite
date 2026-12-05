import { join } from "node:path";
import { Evidence } from "../fixtures/evidence.js";
import { waitReady } from "./ready.js";
import type { InterruptHandler } from "./settle.js";
import type { FlowStep } from "./typing.js";

/** The action log and per-step evidence of one smoke. A failed step throws: nothing is retried or skipped. */
export class SmokeRun {
  readonly fired: string[] = [];
  private readonly evidence: Evidence;

  constructor(lane: string) {
    this.evidence = new Evidence(join(process.cwd(), "artifacts", lane, "run"));
  }

  /** `step:` lines are written bare: the CI summary reads the last one to name the failing step. */
  readonly log = (line: string): void => {
    const stamped = `${new Date().toISOString().slice(11, 19)} ${line}`;
    this.evidence.log(line.startsWith("step: ") ? line : stamped);
    console.log(stamped);
  };

  /** Saves the page source and a screenshot. A dump that cannot be taken is logged and does not change the verdict. */
  async snapshot(browser: WebdriverIO.Browser, name: string): Promise<void> {
    try {
      const source = await waitReady(browser, async () => browser.getPageSource(), {
        what: `source ${name}`,
        timeoutMs: 30_000,
      });
      await this.evidence.capture(name, source);
    } catch (error) {
      this.log(`snapshot ${name} failed: ${error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? "") : ""}`);
    }
  }

  /** The handler table, with every overlay that fires recorded and dumped before it is closed. */
  watch(handlers: readonly InterruptHandler[]): InterruptHandler[] {
    return handlers.map((handler) => ({
      id: handler.id,
      present: (browser) => handler.present(browser),
      handle: async (browser) => {
        this.fired.push(handler.id);
        await this.snapshot(browser, `overlay-${handler.id}`);
        await handler.handle(browser);
      },
    }));
  }

  async step(browser: WebdriverIO.Browser, step: FlowStep): Promise<void> {
    this.log(`step: ${step.name}`);
    const note = await step.run();
    this.log(`${step.name}: ${note}`);
    await this.snapshot(browser, step.name);
  }
}
