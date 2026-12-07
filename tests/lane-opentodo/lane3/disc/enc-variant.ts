import { browser } from "@wdio/globals";
import { shell } from "../../../../src/oracles/adb.js";
import { hideKeyboardIfShown, tapOn } from "../../../../src/mobile/typing.js";
import { type Kit, openApp, sleep } from "../../../../src/mobile/opentodo/kit.js";
import { OT } from "../../../../src/mobile/opentodo/screens.js";
import { OTX } from "../../../../src/mobile/opentodo/lane1-screens.js";
import type { OtRole } from "../../../../src/mobile/opentodo/seed.js";
import { discLine, discStop } from "./support.js";
import {
  ensureStockKeyboard,
  fieldState,
  imeShown,
  nextState,
  passphraseOf,
  passwordFields,
  recordScreen,
  stateTexts,
  typeSecret,
} from "./enc-support.js";

/**
 * TEMPORARY discovery (remove before the PR is marked ready). One encryption-setup variant: fresh app (pm clear), the lane 2
 * path to "Set up encryption" (enc.spec.ts, proven selectors), the passphrase typed by keycodes into both fields, then the
 * keyboard hidden or not (variant), then "Next". After "Next" the page is observed (not retried) for up to 200 s: the busy label
 * ("Deriving keys"), checkbox count and the state texts are logged when they change. The recovery-key screen is never recorded.
 * If the acknowledgement appears, it is ticked and "Turn on encryption" and "I saved it" are tapped (the lane 2 order).
 * Every passphrase is scrubbed from every page source and never logged.
 */
const OBSERVE_MS = 200_000;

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

export interface Variant {
  readonly name: string;
  readonly role: OtRole;
  readonly length: number;
  readonly keyboardHidden: boolean;
  /** Observation window after Next. Default 200 s. */
  readonly observeMs?: number;
}

/** Returns true when the acknowledgement step was reached (the account is then encrypted), false otherwise. */
export async function runEncVariant(kit: Kit, v: Variant): Promise<boolean> {
  const log = kit.run.log;
  discLine(
    `enc ${v.name} setup`,
    `role ${v.role}, passphrase length ${String(v.length)}, keyboard ${v.keyboardHidden ? "hidden before Next" : "shown before Next"}`,
    log,
  );
  await openApp(browser, kit, v.role);
  await tapOn(browser, OT.openMenu, { ...kit.common, name: "open menu" });
  await sleep(1500);
  await tapOn(browser, OT.account(kit.seed.users[v.role].name), { ...kit.common, name: "account" });
  await tapOn(browser, OT.settingsMenuItem, { ...kit.common, name: "settings item" });
  if (!(await clickText("Account", log, "Account section"))) return false;
  if (!(await clickText("End-to-end encryption", log, "encryption page"))) return false;
  await recordScreen(`${v.name}-01-encryption-page`, [], log);
  if (!(await browser.$(OTX.textContains("Set up encryption")).isExisting())) {
    discStop(kit, `enc ${v.name}`, "no Set up encryption control: the account may already be encrypted");
    return false;
  }
  if (!(await clickText("Set up encryption", log, "Set up encryption"))) return false;
  await recordScreen(`${v.name}-02-form-empty`, [], log);

  const pass = passphraseOf(v.length);
  const secrets = [pass];
  discLine(`enc ${v.name} IME`, `stock keyboard: ${String(await ensureStockKeyboard())}`, log);
  const first = (await passwordFields())[0];
  if (first === undefined) {
    discStop(kit, `enc ${v.name} first password field`, "no password field in the page source");
    return false;
  }
  await first.click();
  await typeSecret(pass);
  // With the keyboard up the web view shrinks to its top part, so the second field and Next are hidden (d8 dump, run 47750564095).
  // Close the keyboard once (BACK, only while the IME reports itself shown), then scroll the WEB content, dumping after each swipe.
  if (await imeShown()) {
    await shell("input keyevent 4");
    await sleep(1000);
    discLine(`enc ${v.name} keyboard`, `closed with BACK; IME shown now ${String(await imeShown())}`, log);
  }
  let fields = await passwordFields();
  for (let i = 0; i < 6 && fields.length < 2; i += 1) {
    await shell("input swipe 160 400 160 200 300");
    await sleep(1200);
    await recordScreen(`${v.name}-scroll-${String(i + 1)}`, secrets, log);
    fields = await passwordFields();
  }
  if (fields.length < 2) {
    discStop(kit, `enc ${v.name} second password field`, "only one password field after 6 bounded web scrolls");
    return false;
  }
  await fields[1]?.click();
  await typeSecret(pass);
  if (await imeShown()) await shell("input keyevent 4");
  await sleep(800);
  discLine(`enc ${v.name} fields after typing`, await fieldState(), log);
  await recordScreen(`${v.name}-03-form-filled`, secrets, log);

  if (v.keyboardHidden) {
    await hideKeyboardIfShown(browser, log);
    discLine(`enc ${v.name} IME after hide`, String(await imeShown()), log);
  }
  discLine(`enc ${v.name} before Next`, await nextState(), log);
  for (let i = 0; i < 4 && !(await browser.$(OTX.textContains("Next")).isDisplayed()); i += 1) {
    await shell("input swipe 160 400 160 200 300");
    await sleep(1000);
  }
  discLine(`enc ${v.name} Next displayed`, String(await browser.$(OTX.textContains("Next")).isDisplayed()), log);
  await browser.$(OTX.textContains("Next")).click();
  await sleep(3000);
  discLine(`enc ${v.name} after the Next tap`, await nextState(), log);
  discLine(`enc ${v.name} fields after the Next tap`, await fieldState(), log);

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
    await recordScreen(`${v.name}-04-no-acknowledgement`, secrets, log);
    discLine(`enc ${v.name} result`, "no acknowledgement within 200 s", log);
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
  await recordScreen(`${v.name}-05-after-setup`, secrets, log);
  discLine(
    `enc ${v.name} result`,
    `acknowledged; turn on ${String(turned)}; saved ${String(saved)}; state texts ${stateTexts(await browser.getPageSource(), secrets).join(" / ")}`,
    log,
  );
  return true;
}
