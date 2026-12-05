import { browser } from "@wdio/globals";
import { readOpenTodoSeed } from "../../src/fixtures/product-seed.js";
import { disableImeContactsPrompt, launchFresh } from "../../src/mobile/device.js";
import { isNotReadyError } from "../../src/mobile/errors.js";
import { connectAndSignIn, OT, OT_HANDLERS } from "../../src/mobile/opentodo/screens.js";
import { readAppIdentity } from "../../src/mobile/pins.js";
import { settle } from "../../src/mobile/settle.js";
import { tapOn } from "../../src/mobile/typing.js";
import { Recorder, sleep } from "./recorder.js";

/**
 * TEMPORARY, UNCOUNTED discovery for OpenTodo (Phase 2). Not a smoke attempt; it asserts nothing. It signs in, times the
 * welcome dialog, then records the drawer and the settings screen to find the real Settings marker.
 */
const rec = new Recorder("opentodo");

/** Unverified entry name; used only if it is really on screen, and recorded either way. */
const SETTINGS_ENTRY = 'android=new UiSelector().text("Settings")';

/** Watches without touching anything, to measure when the task list and the welcome dialog appear. */
async function watchLanding(): Promise<string> {
  const started = Date.now();
  let menuAt: number | undefined;
  let welcomeAt: number | undefined;
  while (Date.now() - started < 40_000) {
    const seconds = (): string => ((Date.now() - started) / 1000).toFixed(1);
    try {
      if (menuAt === undefined && (await browser.$(OT.openMenu).isExisting())) {
        menuAt = Date.now();
        rec.log(`task list first seen ${seconds()} s after the sign-in tap`);
        await rec.snapshot(browser, "task-list");
      }
      if (welcomeAt === undefined && (await browser.$(OT.welcome).isExisting())) {
        welcomeAt = Date.now();
        rec.log(`welcome dialog first seen ${seconds()} s after the sign-in tap`);
        await rec.snapshot(browser, "welcome-dialog");
        break;
      }
    } catch (error) {
      if (!isNotReadyError(error)) throw error;
      rec.log(`root-node stall ${seconds()} s after the sign-in tap`);
      await rec.stall(browser, "landing");
    }
    await sleep(500);
  }
  if (menuAt === undefined) return "task list not seen";
  if (welcomeAt === undefined) return "no welcome dialog within 40 s";
  return `welcome dialog ${((welcomeAt - menuAt) / 1000).toFixed(1)} s after the task list`;
}

describe("discovery OpenTodo (uncounted, asserts nothing)", () => {
  it("records the path from launch to the settings screen", async () => {
    const seed = readOpenTodoSeed(process.cwd());
    const app = readAppIdentity(process.cwd(), "opentodo");
    const common = { handlers: OT_HANDLERS, log: rec.log };
    await rec.step(browser, "launch", async () => {
      await disableImeContactsPrompt(rec.log);
      await launchFresh(browser, app, rec.log);
      return undefined;
    });
    await rec.step(browser, "connect-and-sign-in", async () => {
      const methods = await connectAndSignIn(browser, seed, rec.log, (name) => rec.snapshot(browser, name));
      return JSON.stringify(methods);
    });
    await rec.step(browser, "watch-landing", watchLanding);
    await rec.step(browser, "settle-task-list", async () => {
      const fired = await settle(browser, {
        ...common,
        what: "task list",
        target: OT.openMenu,
        quietMs: 8000,
        timeoutMs: 60_000,
      });
      await rec.snapshot(browser, "task-list-quiet");
      return `interrupts: ${fired.join(",") || "none"}`;
    });
    await rec.step(browser, "open-menu", async () => {
      await tapOn(browser, OT.openMenu, { ...common, name: "open menu" });
      await sleep(4000);
      await rec.snapshot(browser, "drawer");
      return undefined;
    });
    await rec.step(browser, "open-settings", async () => {
      if (!(await browser.$(SETTINGS_ENTRY).isExisting())) throw new Error("no element with the exact text Settings");
      await tapOn(browser, SETTINGS_ENTRY, { ...common, name: "settings entry" });
      await sleep(4000);
      await rec.snapshot(browser, "settings");
      await sleep(5000);
      await rec.snapshot(browser, "settings-later");
      return undefined;
    });
    await rec.snapshot(browser, "final");
    rec.finish();
  });
});
