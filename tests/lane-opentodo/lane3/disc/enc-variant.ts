import { browser } from "@wdio/globals";
import { shell } from "../../../../src/oracles/adb.js";
import { type Kit, openApp, sleep } from "../../../../src/mobile/opentodo/kit.js";
import { OT_PROXY_PORT } from "../../../../src/mobile/opentodo/fault-proxy.js";
import { OT } from "../../../../src/mobile/opentodo/screens.js";
import { OTX } from "../../../../src/mobile/opentodo/lane1-screens.js";
import { tapOn } from "../../../../src/mobile/typing.js";
import type { OtRole } from "../../../../src/mobile/opentodo/seed.js";
import { discLine, discStop } from "./support.js";
import {
  barTop,
  bringFieldAboveBar,
  fieldState,
  passwordBoxes,
  nextState,
  passphraseOf,
  passwordFields,
  recordScreen,
  stateTexts,
  summarize,
  typeSecret,
} from "./enc-support.js";

/**
 * TEMPORARY discovery (remove before the PR is marked ready). One encryption-setup variant: fresh app (pm clear), the lane 2
 * path to "Set up encryption" (enc.spec.ts, proven selectors), the first passphrase typed by keycodes, then TAB (keyevent 61)
 * to move focus to the second field of the web form, the confirm passphrase typed, then ENTER (keyevent 66) to submit the web
 * form. The keyboard is NEVER hidden with BACK (run 47754081620: BACK left the encryption page for the Upcoming page). Each step
 * checks by a same-step dump that the page still shows "End-to-end encryption" and aborts with a labelled note if not. After
 * the submit the page is observed (not retried) for up to 200 s: the busy label ("Deriving keys"), the checkbox count and the
 * state texts are logged when they change. The recovery-key screen is never recorded. Passphrases are scrubbed from every dump.
 */
const OBSERVE_MS = 200_000;
const ON_PAGE = "End-to-end encryption";

async function clickText(text: string, log: (line: string) => void, what: string): Promise<boolean> {
  for (let i = 0; i < 3 && !(await browser.$(OTX.textContains(text)).isDisplayed()); i += 1) {
    log(`${what}: not displayed, bounded swipe ${String(i + 1)}`);
    await shell("input swipe 160 320 160 170 300");
    await sleep(1000);
  }
  if (!(await browser.$(OTX.textContains(text)).isDisplayed())) {
    discLine(`enc ${what}`, "not displayed after 3 bounded swipes", log);
    return false;
  }
  await browser.$(OTX.textContains(text)).click();
  await sleep(1500);
  return true;
}

/** True when the page source still shows the encryption page's title (checked after every step). */
async function stillOnPage(): Promise<boolean> {
  return (await browser.getPageSource()).includes(`text="${ON_PAGE}"`);
}

/** A button whose label starts with a submit word (the form's submit control, read from the dump; never assumed). */
const SUBMIT_LABEL = /^(Set up|Enable|Encrypt|Save|Submit|Continue|Confirm|Create|Next)/i;

/**
 * Dumps the page at +2 s, +10 s and +30 s after the last action (the page source is scrubbed; a screenshot only when no
 * password field is on screen). Each dump's visible titles, buttons, errors and password field count are logged.
 */
async function observeAfterSubmit(
  name: string,
  secrets: readonly string[],
  log: (line: string) => void,
): Promise<void> {
  let elapsed = 0;
  for (const at of [2, 10, 30]) {
    await sleep((at - elapsed) * 1000);
    elapsed = at;
    await recordScreen(`${name}-submit-t${String(at)}`, secrets, log);
    const summary = summarize(await browser.getPageSource(), secrets);
    discLine(`enc ${name} submit t+${String(at)}s`, JSON.stringify(summary), log);
  }
}

export interface Variant {
  readonly name: string;
  readonly role: OtRole;
  readonly length: number;
  /** Observation window after the submit. Default 200 s. */
  readonly observeMs?: number;
}

/**
 * Fresh app, then the lane 2 route to the "Set up encryption" form (proven selectors). Shared by every encrypted probe.
 * Each step checks the encryption page title, so a wrong page stops the route (false) instead of continuing on it.
 */
export async function reachSetupForm(kit: Kit, role: OtRole, log: (line: string) => void): Promise<boolean> {
  try {
    await openApp(browser, kit, role);
  } catch (error) {
    const source = await browser.getPageSource();
    if (source.includes("No connection")) {
      discStop(
        kit,
        "encrypted setup route",
        "HARNESS: the connect screen shows No connection (the server is not reachable from the emulator); no verdict",
      );
      return false;
    }
    throw error;
  }
  await tapOn(browser, OT.openMenu, { ...kit.common, name: "open menu" });
  await sleep(1500);
  await tapOn(browser, OT.account(kit.seed.users[role].name), { ...kit.common, name: "account" });
  await tapOn(browser, OT.settingsMenuItem, { ...kit.common, name: "settings item" });
  if (!(await clickText("Account", log, "Account section"))) return false;
  if (!(await clickText(ON_PAGE, log, "encryption page"))) return false;
  await recordScreen(`${role}-01-encryption-page`, [], log);
  if (!(await stillOnPage())) {
    discStop(kit, `enc ${role} encryption page`, "the encryption page title is not in the dump");
    return false;
  }
  if (!(await clickText("Set up encryption", log, "Set up encryption"))) return false;
  await recordScreen(`${role}-02-form-empty`, [], log);

  return true;
}

/**
 * Preflight before the setup form is filled (run 48151072338: the form said "You are offline. This needs a connection to your
 * server." and Next did not advance). Logs the proxy mode (forced to pass), the server's /healthz from the runner (direct and
 * through the proxy), from the emulator through the proxy, and the connectivity flags. A labelled HARNESS stop when the
 * emulator cannot reach the server through the proxy.
 */
async function preflight(kit: Kit, name: string, log: (line: string) => void): Promise<boolean> {
  discLine(`enc ${name} proxy mode before the form`, kit.proxy.getMode(), log);
  kit.proxy.setMode("pass");
  discLine(`enc ${name} proxy mode now`, kit.proxy.getMode(), log);
  const probe = async (url: string): Promise<string> => {
    try {
      return String((await fetch(url, { signal: AbortSignal.timeout(5000) })).status);
    } catch (error) {
      return `error ${error instanceof Error ? error.name : "unknown"}`;
    }
  };
  discLine(`enc ${name} runner GET server /healthz`, await probe(`${kit.seed.baseUrl}/healthz`), log);
  discLine(
    `enc ${name} runner GET proxy /healthz`,
    await probe(`http://127.0.0.1:${String(OT_PROXY_PORT)}/healthz`),
    log,
  );
  // Run 48162370298: wget is absent on this image ("wget: inaccessible or not found"), so a missing tool is NOT a
  // refused connection. The check uses nc when the image has it: a present nc that fails stops the run (HARNESS). With no
  // nc, the reach is judged by the app itself (openApp signed in through the same proxy before this point).
  const port = String(OT_PROXY_PORT);
  const emulator = await shell(
    `if command -v nc >/dev/null 2>&1; then nc -z -w 3 10.0.2.2 ${port} >/dev/null 2>&1; echo nc=$?; else echo nc=absent; fi; true`,
  );
  discLine(`enc ${name} emulator reach of the proxy port (nc)`, emulator.trim().slice(0, 80), log);
  const airplane = (await shell("settings get global airplane_mode_on; true")).trim();
  discLine(`enc ${name} airplane_mode_on`, airplane, log);
  const validated = (await shell("dumpsys connectivity | grep -i validated | head -3; true")).trim();
  discLine(`enc ${name} connectivity validated`, validated.replace(/\s+/g, " ").slice(0, 240), log);
  if (/nc=[1-9]/.test(emulator)) {
    discStop(
      kit,
      `enc ${name} preflight`,
      "HARNESS: the emulator cannot GET /healthz through the proxy (10.0.2.2:18082); no verdict on the encryption setup",
    );
    return false;
  }
  return true;
}

/** Returns true when the acknowledgement step was reached (the account is then encrypted), false otherwise. */
export async function runEncVariant(kit: Kit, v: Variant): Promise<boolean> {
  const log = kit.run.log;
  discLine(`enc ${v.name} setup`, `role ${v.role}, passphrase length ${String(v.length)}`, log);
  if (!(await reachSetupForm(kit, v.role, log))) return false;
  if (!(await preflight(kit, v.name, log))) return false;

  const pass = passphraseOf(v.length);
  const secrets = [pass];
  const first = (await passwordFields())[0];
  if (first === undefined) {
    discStop(kit, `enc ${v.name} first password field`, "no password field in the page source");
    return false;
  }
  const fieldBox = await bringFieldAboveBar(log);
  if (fieldBox === undefined) {
    discStop(
      kit,
      `enc ${v.name} field above the bar`,
      "the first passphrase field cannot be scrolled above the bottom bar (see the field bounds notes)",
    );
    return false;
  }
  await shell(
    `input tap ${String(Math.round((fieldBox[0] + fieldBox[2]) / 2))} ${String(Math.round((fieldBox[1] + fieldBox[3]) / 2))}`,
  );
  await typeSecret(pass);
  discLine(`enc ${v.name} field 1 typed`, await fieldState(), log);

  // The second field is found in the page source (every password node, in order) and brought above the bottom bar by
  // scrolling (run 48106774843: TAB left the focus flag false everywhere, so the flag is not used). Tapped by fresh bounds.
  let second: [number, number, number, number] | undefined;
  for (let i = 0; i <= 4 && second === undefined; i += 1) {
    const source = await browser.getPageSource();
    const boxes = passwordBoxes(source);
    const bar = barTop(source);
    discLine(
      `enc ${v.name} password boxes (step ${String(i)})`,
      `${String(boxes.length)} field(s); bar top ${bar === undefined ? "none" : String(bar)}`,
      log,
    );
    const candidate = boxes[1];
    if (candidate !== undefined && (bar === undefined || candidate[3] <= bar - 4)) {
      second = candidate;
      break;
    }
    if (i === 4) break;
    await shell("input swipe 160 320 160 200 350");
    await sleep(1000);
  }
  if (second === undefined) {
    discStop(
      kit,
      `enc ${v.name} second field`,
      "the second password field cannot be brought above the bottom bar (see the notes)",
    );
    return false;
  }
  await shell(
    `input tap ${String(Math.round((second[0] + second[2]) / 2))} ${String(Math.round((second[1] + second[3]) / 2))}`,
  );
  await sleep(800);
  await typeSecret(pass);
  discLine(`enc ${v.name} fields after typing`, await fieldState(), log);
  await recordScreen(`${v.name}-04-form-filled`, secrets, log);
  if (!(await stillOnPage())) {
    discStop(kit, `enc ${v.name} after typing`, "the encryption page title is gone after typing");
    return false;
  }

  // Run 48151072338: getText() on a password field returns the masked characters, so a comparison with the passphrase is always
  // false (a test bug, not a finding). What the UI exposes is the length of the masked text: both lengths are recorded, and
  // the equality of the two values is NOT observable here (it is only judged by the form's own mismatch message, if any).
  const lengths = (await Promise.all((await passwordFields()).map((f) => f.getText()))).map((t) => t.length);
  discLine(
    `enc ${v.name} masked lengths of the two fields (equality of values not observable)`,
    `${lengths.join(",")} expected ${String(v.length)}`,
    log,
  );

  // Submit with ENTER inside the focused field (a web form submits on Enter).
  discLine(`enc ${v.name} before submit`, await nextState(), log);
  await shell("input keyevent 66");
  discLine(`enc ${v.name} after submit, page still encryption`, String(await stillOnPage()), log);
  await observeAfterSubmit(`${v.name}-enter`, secrets, log);
  discLine(`enc ${v.name} fields after submit`, await fieldState(), log);

  // ENTER did not submit (the form is still shown): tap the submit button by its fresh bounds, once, then observe again.
  if (await stillOnPage()) {
    const submitBox = await bringFieldAboveBar(log, (n) => {
      const label = /text="([^"]*)"/.exec(n)?.[1] ?? "";
      return n.includes('class="android.widget.Button"') && SUBMIT_LABEL.test(label);
    });
    if (submitBox === undefined) {
      discLine(`enc ${v.name} submit button`, "no submit-labelled button with bounds above the bar", log);
    } else {
      await shell(
        `input tap ${String(Math.round((submitBox[0] + submitBox[2]) / 2))} ${String(Math.round((submitBox[1] + submitBox[3]) / 2))}`,
      );
      discLine(`enc ${v.name} proxy mode before the button tap`, kit.proxy.getMode(), log);
      kit.proxy.setMode("pass");
      discLine(`enc ${v.name} submit button`, "tapped once by fresh bounds (proxy forced to pass)", log);
      await observeAfterSubmit(`${v.name}-button`, secrets, log);
      discLine(`enc ${v.name} after the button, page still encryption`, String(await stillOnPage()), log);
    }
  }

  const start = Date.now();
  let last = "";
  let acknowledged = false;
  while (Date.now() - start < (v.observeMs ?? OBSERVE_MS)) {
    const boxes = await browser.$$("android.widget.CheckBox");
    const source = await browser.getPageSource();
    const busy = /Deriving keys/.test(source);
    const texts = stateTexts(source, secrets).join(" / ");
    const line = `busy=${String(busy)} checkbox=${String(boxes.length)} texts=${texts}`;
    if (line !== last) {
      discLine(`enc ${v.name} observe t+${String(Math.round((Date.now() - start) / 1000))}s`, line, log);
      last = line;
    }
    if (boxes.length > 0) {
      acknowledged = true;
      break;
    }
    await sleep(10_000);
  }
  if (!acknowledged) {
    await recordScreen(`${v.name}-05-no-acknowledgement`, secrets, log);
    discLine(`enc ${v.name} result`, "no acknowledgement within the window", log);
    return false;
  }
  // The recovery-key screen: controls counted only, nothing dumped or captured (the key is on it).
  discLine(`enc ${v.name} recovery-key screen`, "shown; NOT recorded (the recovery key is on it)", log);
  const boxes = await browser.$$("android.widget.CheckBox");
  await boxes[0]?.click();
  await sleep(1000);
  const turned = await clickText("Turn on encryption", log, "Turn on encryption");
  const saved = turned && (await clickText("I saved it", log, "I saved it"));
  await sleep(5000);
  await recordScreen(`${v.name}-06-after-setup`, secrets, log);
  discLine(`enc ${v.name} result`, `acknowledged; turn on ${String(turned)}; saved ${String(saved)}`, log);
  return true;
}
