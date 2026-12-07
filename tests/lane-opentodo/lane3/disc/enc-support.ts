import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { ensureStockKeyboard, screenshot, shell, typeByKeys } from "../../../../src/oracles/adb.js";
import { parseSize } from "../../../../src/mobile/opentodo/display.js";
import { OTX } from "../../../../src/mobile/opentodo/lane1-screens.js";
import { DISC_DIR, discLine } from "./support.js";

/**
 * TEMPORARY discovery helpers for the encrypted-account investigation (remove before the PR is marked ready). Used by d8 only.
 * Secrets: every passphrase is generated per run, masked with ::add-mask:: before its first use, typed by keycodes
 * (typeByKeys, not Appium), and scrubbed from every page source written here. The recovery key is shown on one screen of the
 * setup: that screen is NEVER dumped or screenshotted; only its controls are counted. A screenshot is taken only when no
 * password field is on screen. Lengths of the fields are recorded, never their text.
 */
export const ENC_DIR = join(DISC_DIR, "enc");

/** A passphrase of exactly `length` characters from [A-Za-z0-9_-] (the characters typeByKeys can send), masked before use. */
export function passphraseOf(length: number): string {
  const value = randomBytes(length * 2)
    .toString("base64url")
    .replace(/[^A-Za-z0-9_-]/g, "")
    .slice(0, length);
  if (value.length !== length) throw new Error("enc: could not make a passphrase of the requested length");
  process.stdout.write(`::add-mask::${value}\n`);
  return value;
}

/** Removes the passphrase text and the value of every password node from a page source. Secrets never leave this function. */
export function scrubSource(source: string, secrets: readonly string[]): string {
  let out = source.replace(/(<android\.widget\.EditText[^>]*password="true"[^>]*?)\s+text="[^"]*"/g, '$1 text=""');
  for (const s of secrets) {
    if (s.length > 0) out = out.split(s).join("[PASSPHRASE]");
  }
  return out;
}

export async function passwordFields(): Promise<WebdriverIO.Element[]> {
  return [...(await browser.$$('//android.widget.EditText[@password="true"]'))];
}

/** Page source (scrubbed) and a screenshot, the screenshot only with no password field on screen. Returns what was saved. */
export async function recordScreen(
  name: string,
  secrets: readonly string[],
  log: (line: string) => void,
): Promise<void> {
  mkdirSync(ENC_DIR, { recursive: true });
  const source = await browser.getPageSource();
  writeFileSync(join(ENC_DIR, `${name}.xml`), scrubSource(source, secrets), "utf8");
  const pw = (await passwordFields()).length;
  if (pw > 0) {
    discLine(`enc ${name} screenshot`, `skipped: ${String(pw)} password field(s) on screen`, log);
    return;
  }
  try {
    writeFileSync(join(ENC_DIR, `${name}.png`), await screenshot());
    discLine(`enc ${name} screenshot`, "saved", log);
  } catch {
    discLine(`enc ${name} screenshot`, "unavailable", log);
  }
}

/** Visible texts that describe the setup's state, read from the source and printed (never a passphrase, never a key). */
export function stateTexts(source: string, secrets: readonly string[]): string[] {
  const scrubbed = scrubSource(source, secrets);
  const found = new Set<string>();
  for (const m of scrubbed.matchAll(/text="([^"]{3,200})"/g)) {
    const t = m[1] ?? "";
    if (/passphrase|key|deriv|turn|saved|error|need|match|encrypt|character|lock|checkbox|next|cancel/i.test(t))
      found.add(t);
  }
  return [...found];
}

/** Both password fields: presence, enabled and length of their text (never the text). */
export async function fieldState(): Promise<string> {
  const fields = await passwordFields();
  const parts: string[] = [];
  for (const f of fields) {
    const text = await f.getText();
    parts.push(`enabled=${String(await f.isEnabled())} length=${String(text.length)}`);
  }
  return `fields=${String(fields.length)} ${parts.join(" | ")}`;
}

/** The Next control: exists, enabled, clickable, bounds, and whether its centre is inside the screen and above the keyboard. */
export async function nextState(): Promise<string> {
  const el = await browser.$(OTX.textContains("Next"));
  if (!(await el.isExisting())) return "Next: not in the page source";
  const enabled = await el.isEnabled();
  const clickable = await el.getAttribute("clickable");
  const bounds = await el.getAttribute("bounds");
  const size = parseSize(await shell("wm size; true"));
  const ime = await imeShown();
  return `Next: enabled=${String(enabled)} clickable=${String(clickable)} bounds=${String(bounds)} screen=${size ? `${String(size.width)}x${String(size.height)}` : "unknown"} ime=${String(ime)}`;
}

/** Whether the input method reports itself shown (dumpsys input_method, the flag only). */
export async function imeShown(): Promise<boolean> {
  const out = await shell("dumpsys input_method | grep -E 'mInputShown=|isInputViewShown=' | head -2; true");
  return /mInputShown=true|isInputViewShown=true/.test(out);
}

/** Types a passphrase into the focused field by keycodes. */
export async function typeSecret(passphrase: string): Promise<void> {
  await typeByKeys(passphrase);
}

export { ensureStockKeyboard };
