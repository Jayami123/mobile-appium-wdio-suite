import type { Browser } from "webdriverio";
import type { Evidence } from "../../fixtures/evidence.js";
import { emulatorUrl, type OpenTodoSmokeSeed } from "../../fixtures/product-seed.js";
import { keyEvent } from "../../oracles/adb.js";
import {
  dump,
  launchFresh,
  pollUntil,
  StepFailure,
  tapAndExpect,
  tapNode,
  typeInto,
  waitForFocus,
} from "../../oracles/emulator.js";
import { byId, byText, describeScreen, type UiNode } from "../../oracles/ui.js";

/** Package and launch activity: aapt2 dump badging, run 47400560542 (artifact p3-probe-ot, badging.txt). */
export const OPENTODO = {
  appPackage: "app.opentodo",
  appActivity: "app.opentodo.MainActivity",
} as const;

const PKG = OPENTODO.appPackage;

/** Native setup screen ids, read from run 47400560542 (p3-probe-ot, ui/003 and ui/004). Never tap home_only_link: it opens the docs site. */
export const OT_IDS = {
  address: "app.opentodo:id/address",
  connect: "app.opentodo:id/connect",
  message: "app.opentodo:id/message",
} as const;

const isEdit = (n: UiNode): boolean => n.pkg === PKG && /EditText/.test(n.cls);
const isEmailField = (n: UiNode): boolean => isEdit(n) && !n.password;
const isPasswordField = (n: UiNode): boolean => isEdit(n) && n.password;
const norm = (t: string): string => t.replace(/’/g, "'");

/** The plain-http warning after the first CONNECT tap: message contains "isn't encrypted" and the button reads CONNECT ANYWAY (ui/005). */
export const isHttpWarning = (nodes: UiNode[]): boolean =>
  nodes.some((n) => n.pkg === PKG && n.id === OT_IDS.message && norm(n.text).includes("isn't encrypted")) &&
  nodes.some((n) => n.pkg === PKG && n.id === OT_IDS.connect && n.text === "CONNECT ANYWAY");

/** The task list. The WebView exposes no resource ids, so the exact accessible name "Open menu" (a Button) marks it (ui/011). */
export const isTaskList = (nodes: UiNode[]): boolean =>
  nodes.some((n) => n.pkg === PKG && n.cls.endsWith("Button") && n.text === "Open menu");

export async function connectAndSignIn(driver: Browser, ev: Evidence, seed: OpenTodoSmokeSeed): Promise<void> {
  ev.log(`launch: ${await launchFresh(PKG, OPENTODO.appActivity)}`);
  ev.log(`focus: ${(await waitForFocus(PKG, 90_000)).activity}`);
  await typeInto(driver, ev, "address", PKG, byId(OT_IDS.address), emulatorUrl(seed.baseUrl));
  await tapAndExpect(driver, ev, "connect-1", PKG, byId(OT_IDS.connect), isHttpWarning, {
    timeoutMs: 45_000,
    intervalMs: 3000,
  });
  await tapAndExpect(driver, ev, "connect-2", PKG, byId(OT_IDS.connect), (nodes) => nodes.some(isPasswordField), {
    timeoutMs: 60_000,
    intervalMs: 3000,
  });
  await typeInto(driver, ev, "email", PKG, isEmailField, seed.ownerEmail);
  await typeInto(driver, ev, "password", PKG, isPasswordField, seed.ownerPassword, true);
  await keyEvent(66);
  const landed = await pollUntil(
    async () => {
      const nodes = await dump(driver, ev, "after-submit");
      if (isTaskList(nodes)) return nodes;
      const close = nodes.find((n) => n.pkg === PKG && n.cls.endsWith("Button") && n.text === "Close");
      if (close !== undefined) {
        ev.log("welcome dialog: tapped exact Close");
        await tapNode(close);
      }
      return undefined;
    },
    { timeoutMs: 60_000, intervalMs: 4000 },
  );
  if (landed.value === undefined) throw new StepFailure("sign-in", "task list not reached after the keyboard submit");
}

/**
 * Settings screen. HYPOTHESIS for CI attempt 1: the drawer entry is the exact name "Settings" and leaving the task list
 * ("Add task" gone) marks arrival. The drawer and settings dumps, with every id and name, are always saved; attempt 2 replaces
 * this with markers read from them.
 */
export async function openSettings(driver: Browser, ev: Evidence): Promise<{ ids: string[]; names: string[] }> {
  await tapAndExpect(
    driver,
    ev,
    "open-menu",
    PKG,
    (n) => n.cls.endsWith("Button") && n.text === "Open menu",
    (nodes) => nodes.some((n) => n.pkg === PKG && n.text === "Settings"),
    { timeoutMs: 20_000 },
  );
  const after = await tapAndExpect(
    driver,
    ev,
    "settings",
    PKG,
    byText("Settings"),
    (nodes) => !nodes.some((n) => n.pkg === PKG && n.text === "Add task"),
    { timeoutMs: 20_000 },
  );
  const screen = describeScreen(after.filter((n) => n.pkg === PKG));
  ev.log(`settings ids: ${screen.ids.join(" | ")}`);
  ev.log(`settings names: ${screen.names.join(" | ")}`);
  return screen;
}
