import { browser } from "@wdio/globals";
import { readOpenTodoSeed } from "../../src/fixtures/product-seed.js";
import { launchFresh } from "../../src/mobile/device.js";
import { isNotReadyError } from "../../src/mobile/errors.js";
import { OT, OT_HANDLERS, signInSteps } from "../../src/mobile/opentodo/screens.js";
import { readAppIdentity } from "../../src/mobile/pins.js";
import { settle, type InterruptHandler } from "../../src/mobile/settle.js";
import { hideKeyboardIfShown, tapOn } from "../../src/mobile/typing.js";
import { Recorder, sleep } from "./recorder.js";

/**
 * TEMPORARY, UNCOUNTED discovery for OpenTodo (Phase 2). Not a smoke attempt; it asserts nothing. It signs in, clears
 * the first-run overlays, then walks the task list, the drawer and Settings to find the real Settings marker.
 */
const rec = new Recorder("opentodo");

/** Unverified entry name; used only if it is really on screen, and recorded either way. */
const SETTINGS_ENTRY = 'android=new UiSelector().text("Settings")';
const SCROLL_TO_SETTINGS =
  'android=new UiScrollable(new UiSelector().scrollable(true)).scrollIntoView(new UiSelector().text("Settings"))';

/** Watches without touching anything, to time the task list and the welcome dialog. */
async function watchLanding(): Promise<string> {
  const started = Date.now();
  let menuAt: number | undefined;
  let welcomeAt: number | undefined;
  while (Date.now() - started < 20_000) {
    const seconds = (): string => ((Date.now() - started) / 1000).toFixed(1);
    try {
      if (menuAt === undefined && (await browser.$(OT.openMenu).isExisting())) {
        menuAt = Date.now();
        rec.log(`task list first seen ${seconds()} s after the sign-in tap`);
        await rec.snapshot(browser, "landing-task-list");
      }
      if (welcomeAt === undefined && (await browser.$(OT.welcome).isExisting())) {
        welcomeAt = Date.now();
        rec.log(`welcome dialog first seen ${seconds()} s after the sign-in tap`);
        break;
      }
    } catch (error) {
      if (!isNotReadyError(error)) throw error;
      rec.log(`root-node stall ${seconds()} s after the sign-in tap`);
      await rec.stall(browser, "landing");
    }
    await sleep(500);
  }
  const menu = menuAt === undefined ? "task list not seen" : "task list seen";
  return `${menu}, ${welcomeAt === undefined ? "no welcome dialog" : "welcome dialog seen"}`;
}

/** Clears known overlays until the target has been free of them for `quietMs`. */
async function clear(
  handlers: readonly InterruptHandler[],
  what: string,
  quietMs: number,
  target?: string,
): Promise<string> {
  const fired = await settle(browser, {
    what,
    handlers,
    ...(target === undefined ? {} : { target }),
    quietMs,
    timeoutMs: 60_000,
    log: rec.log,
  });
  return `overlays: ${fired.join(",") || "none"}`;
}

describe("discovery OpenTodo (uncounted, asserts nothing)", () => {
  it("walks from launch through sign-in, the task list and the drawer to Settings", async () => {
    const seed = readOpenTodoSeed(process.cwd());
    const app = readAppIdentity(process.cwd(), "opentodo");
    const handlers = rec.watch(OT_HANDLERS);
    const common = { handlers, log: rec.log };
    await rec.step(browser, "launch", async () => {
      await launchFresh(browser, app, rec.log);
      return "launched";
    });
    for (const step of signInSteps(browser, seed, common)) {
      await rec.step(browser, step.name, () => step.run());
    }
    await rec.step(browser, "watch-landing", watchLanding);
    await rec.step(browser, "task-list", async () => {
      const note = await clear(handlers, "task list", 8000, OT.openMenu);
      await hideKeyboardIfShown(browser, rec.log);
      return note;
    });
    await rec.step(browser, "drawer", async () => {
      await tapOn(browser, OT.openMenu, { ...common, name: "open menu" });
      await sleep(3000);
      return clear(handlers, "drawer", 3000);
    });
    await rec.step(browser, "settings", async () => {
      // A dismissal during a retry can close the drawer, so open it again if its button is showing.
      if (!(await browser.$(SETTINGS_ENTRY).isExisting()) && (await browser.$(OT.openMenu).isExisting())) {
        await tapOn(browser, OT.openMenu, { ...common, name: "open menu again" });
        await sleep(3000);
      }
      if (!(await browser.$(SETTINGS_ENTRY).isExisting())) {
        rec.log("no exact text Settings in view; scrolling the drawer");
        await browser.$(SCROLL_TO_SETTINGS).isExisting();
      }
      if (!(await browser.$(SETTINGS_ENTRY).isExisting())) throw new Error("no element with the exact text Settings");
      await tapOn(browser, SETTINGS_ENTRY, { ...common, name: "settings entry" });
      await sleep(4000);
      return clear(handlers, "settings", 3000);
    });
    await rec.step(browser, "settings-later", async () => {
      await sleep(5000);
      return "second dump of the screen reached";
    });
    await rec.snapshot(browser, "final");
    rec.finish();
  });
});
