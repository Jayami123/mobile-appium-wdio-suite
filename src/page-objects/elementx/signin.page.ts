import type { Browser } from "webdriverio";
import type { Evidence } from "../../fixtures/evidence.js";
import type { SynapseSmokeSeed } from "../../fixtures/product-seed.js";
import {
  dump,
  hideKeyboardOrScrollTo,
  launchFresh,
  pollUntil,
  StepFailure,
  tapAndExpect,
  typeInto,
  waitForFocus,
} from "../../oracles/emulator.js";
import { byId, byText, clickableAncestor, describeScreen, type UiNode } from "../../oracles/ui.js";

/** Package and launch activity: aapt2 dump badging, run 47400560542 (artifact p3-probe-ex, badging.txt). */
export const ELEMENT_X = {
  appPackage: "io.element.android.x",
  appActivity: "io.element.android.x.MainActivity",
} as const;

const PKG = ELEMENT_X.appPackage;

/** Resource ids read from the dumps of run 47400560542 (artifact p3-probe-ex, ui/001, 002, 005). */
export const EX_IDS = {
  signIn: "onboarding-sign_in",
  server: "change_server-server",
  continue: "login-continue",
  user: "login-email_username",
  password: "login-password",
} as const;

const has =
  (id: string) =>
  (nodes: UiNode[]): boolean =>
    nodes.some((n) => n.pkg === PKG && n.id === id);

/** The notifications prompt: its "Not now" is non-clickable text; the tap goes to the clickable parent (run 47400560542, ui/009). */
export const isNotificationsPrompt = (nodes: UiNode[]): boolean =>
  nodes.some((n) => n.pkg === PKG && n.text === "Allow notifications and never miss a message");

/**
 * Chats screen marker. HYPOTHESIS for CI attempt 1: no dump of the Chats screen exists yet, so attempt 1 accepts the
 * exact name "Chats" or the empty-state "No chats yet" and ALWAYS saves the dump with every id and name. Attempt 2 replaces
 * this with a stable resource id taken from that dump (owner condition).
 */
export const isChatsScreen = (nodes: UiNode[]): boolean =>
  nodes.some((n) => n.pkg === PKG && (n.text === "Chats" || n.text === "No chats yet" || n.desc === "Chats"));

export async function signInToChats(
  driver: Browser,
  ev: Evidence,
  seed: SynapseSmokeSeed,
): Promise<{ ids: string[]; names: string[] }> {
  ev.log(`launch: ${await launchFresh(PKG, ELEMENT_X.appActivity)}`);
  const focus = await waitForFocus(PKG, 90_000);
  ev.log(`focus: ${focus.pkg}/${focus.activity}`);

  await tapAndExpect(driver, ev, "sign-in", PKG, byId(EX_IDS.signIn), has(EX_IDS.server), { timeoutMs: 60_000 });
  await typeInto(driver, ev, "server", PKG, byId(EX_IDS.server), seed.publicHttpsUrl);
  await tapAndExpect(driver, ev, "server-continue", PKG, byId(EX_IDS.continue), has(EX_IDS.password), {
    timeoutMs: 90_000,
    intervalMs: 3000,
  });
  await typeInto(driver, ev, "username", PKG, byId(EX_IDS.user), seed.aliceUserId);
  ev.log(`keyboard: ${await hideKeyboardOrScrollTo(driver, ev, EX_IDS.password)}`);
  if (!has(EX_IDS.password)(await dump(driver, ev, "after-keyboard-hide"))) {
    throw new StepFailure("keyboard", "login-password is not present after hiding the keyboard");
  }
  await typeInto(driver, ev, "password", PKG, byId(EX_IDS.password), seed.alicePassword, true);
  ev.log(`keyboard: ${await hideKeyboardOrScrollTo(driver, ev, EX_IDS.continue)}`);
  await tapAndExpect(
    driver,
    ev,
    "login-continue",
    PKG,
    byId(EX_IDS.continue),
    (nodes) => !has(EX_IDS.password)(nodes) && nodes.some((n) => n.pkg === PKG),
    { timeoutMs: 90_000, intervalMs: 3000 },
  );

  // Post-login prompts: dismiss the notifications screen by tapping the clickable parent of the exact text "Not now".
  // Bounded loop, each round asserts progress; it ends on the Chats screen.
  for (let round = 0; round < 4; round += 1) {
    const nodes = await dump(driver, ev, `post-login-${String(round)}`);
    if (isChatsScreen(nodes)) break;
    if (!isNotificationsPrompt(nodes)) {
      const settled = await pollUntil(
        async () => {
          const next = await dump(driver, ev, `post-login-wait-${String(round)}`);
          return isChatsScreen(next) || isNotificationsPrompt(next) ? next : undefined;
        },
        { timeoutMs: 60_000, intervalMs: 4000 },
      );
      if (settled.value === undefined) break;
      continue;
    }
    await tapAndExpect(
      driver,
      ev,
      `not-now-${String(round)}`,
      PKG,
      byText("Not now"),
      (n) => !isNotificationsPrompt(n),
      {
        tapOn: (nodes2, found) => clickableAncestor(nodes2, found),
        timeoutMs: 30_000,
      },
    );
  }
  const final = await dump(driver, ev, "chats-final");
  const screen = describeScreen(final.filter((n) => n.pkg === PKG));
  ev.log(`final screen ids: ${screen.ids.join(" | ")}`);
  ev.log(`final screen names: ${screen.names.join(" | ")}`);
  if (!isChatsScreen(final))
    throw new StepFailure("chats", "Chats screen not reached; see chats-final dump, ids and names");
  return screen;
}
