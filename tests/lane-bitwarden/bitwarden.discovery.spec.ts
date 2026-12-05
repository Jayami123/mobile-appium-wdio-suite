// TEMPORARY (Phase 2 discovery, uncounted, D8): never asserts. Removed from the PR once the markers are frozen.
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { browser } from "@wdio/globals";
import { readVaultwardenSeed } from "../../src/fixtures/product-seed.js";
import {
  afterAction,
  centre,
  NEW_WALK,
  nextAction,
  parseNodes,
  screenSignature,
  type Action,
} from "../../src/mobile/bitwarden/discovery.js";
import { recordScreenCapture } from "../../src/mobile/bitwarden/screen-capture.js";
import { launchFresh } from "../../src/mobile/device.js";
import { readAppIdentity } from "../../src/mobile/pins.js";
import { waitReady } from "../../src/mobile/ready.js";
import { SmokeRun } from "../../src/mobile/smoke-run.js";
import { hideKeyboardIfShown } from "../../src/mobile/typing.js";

const MAX_LOOKS = 70;

const firstLine = (error: unknown): string =>
  error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? "") : "unknown";

/** Walks from a fresh launch towards the vault list. Every look is dumped; a failing step is logged and the walk goes on. */
describe("P3 Bitwarden discovery (uncounted)", () => {
  it("records the screens between launch and the vault list", async () => {
    const run = new SmokeRun("bitwarden");
    const seed = readVaultwardenSeed(process.cwd());
    const dir = join(process.cwd(), "artifacts", "bitwarden", "run");
    run.log(`discovery: server address scheme ${new URL(seed.publicHttpsUrl).protocol}`);

    try {
      await run.step(browser, {
        name: "launch",
        run: async () => {
          await launchFresh(browser, readAppIdentity(process.cwd(), "bitwarden"), run.log);
          return "launched";
        },
      });
    } catch (error) {
      run.log(`launch failed: ${firstLine(error)}`);
    }

    const values = { server: seed.publicHttpsUrl, email: seed.email, password: seed.masterPassword } as const;
    let state = NEW_WALK;
    let lastSignature = "";
    let failures = 0;
    for (let look = 1; look <= MAX_LOOKS; look++) {
      await sleep(2000);
      const name = `walk-${String(look).padStart(2, "0")}`;
      let nodes;
      try {
        const source = await waitReady(browser, async () => browser.getPageSource(), {
          what: `source ${name}`,
          timeoutMs: 30_000,
        });
        nodes = parseNodes(source);
      } catch (error) {
        run.log(`${name}: page source failed: ${firstLine(error)}`);
        continue;
      }
      const signature = screenSignature(nodes);
      if (signature !== lastSignature) {
        lastSignature = signature;
        await run.snapshot(browser, name);
        await recordScreenCapture(browser, dir, name, run.log);
      }
      const action: Action = nextAction(nodes, state, { server: values.server, email: values.email });
      run.log(
        `${name}: action ${action.kind}${action.kind === "tap" ? ` ${action.why}` : ""}${action.kind === "type" ? ` ${action.field}` : ""}${action.kind === "stop" ? ` (${action.reason})` : ""}`,
      );
      if (action.kind === "stop") {
        await run.snapshot(browser, `${name}-final`);
        await recordScreenCapture(browser, dir, `${name}-final`, run.log);
        break;
      }
      if (action.kind === "wait") {
        state = afterAction(state, action);
        continue;
      }
      try {
        const at = centre(action.node);
        if (at === undefined) throw new Error("node has no bounds");
        await browser.execute("mobile: clickGesture", { x: at.x, y: at.y });
        if (action.kind === "type") {
          // `mobile: type` is the method that took on Compose fields in the Element X lane. Never read back, never logged.
          await browser.execute("mobile: type", { text: values[action.field] });
          run.log(
            `${action.field}: typed with mobile: type, ${String(values[action.field].length)} characters (not read back)`,
          );
          await hideKeyboardIfShown(browser, run.log);
        }
        state = afterAction(state, action);
        failures = 0;
      } catch (error) {
        failures += 1;
        run.log(`${name}: action failed: ${firstLine(error)}`);
        if (failures >= 2) {
          run.log("two failed actions in a row: stopping the walk");
          break;
        }
      }
    }
    await run.snapshot(browser, "end");
    await recordScreenCapture(browser, dir, "end", run.log);
  });
});
