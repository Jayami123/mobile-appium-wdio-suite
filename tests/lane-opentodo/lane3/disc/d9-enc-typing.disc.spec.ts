import { randomBytes } from "node:crypto";
import { browser } from "@wdio/globals";
import { shell, typeByKeys } from "../../../../src/oracles/adb.js";
import { closeKit, openKit, sleep, type Kit } from "../../../../src/mobile/opentodo/kit.js";
import { maskCommand } from "../../../../src/mobile/opentodo/secret-scrub.js";
import { discLine, discStop } from "./support.js";
import { reachSetupForm } from "./enc-variant.js";
import { bringFieldAboveBar, ENC_DIR, passphraseOf, scrubSource } from "./enc-support.js";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * TEMPORARY discovery (remove before the PR is marked ready). OpenTodo lane 3, probe d9 (the encryption form's typing).
 * Hypothesis (run 48069404970): the first passphrase field loses focus while it is typed key by key, the remaining key
 * codes go to the page, and single-key shortcuts navigate away (web/src/app/shortcuts/dispatch.ts; the sequence 'g' 'u' goes
 * to Upcoming). Two variants, one per `it`, each on a fresh app (pm clear), memberA:
 * (A) chunked typing: the passphrase in chunks of 4 key codes; after EACH chunk a scrubbed dump records the number of password
 *     fields, whether a password field is focused, whether the encryption title is on the page, whether Upcoming is. If the field
 *     lost focus, it is tapped again (bounds from the fresh dump) before the next chunk. Only lengths are recorded.
 * (B) one `input text` call with an alphanumeric passphrase (one adb call into the focused field, output discarded).
 * Never BACK. No recovery-key dump. No screenshot while a password field is on screen. Passphrases are masked and scrubbed.
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

const ON_PAGE = "End-to-end encryption";

/** Alphanumeric only, so one `input text` call can type it; masked before use. */
function passphraseAlnum(length: number): string {
  const value = randomBytes(length * 2)
    .toString("base64")
    .replace(/[^A-Za-z0-9]/g, "")
    .slice(0, length);
  if (value.length !== length) throw new Error("enc: could not make an alphanumeric passphrase");
  process.stdout.write(maskCommand(value));
  return value;
}

/** The shared route (enc-variant.ts reachSetupForm): stops on the first step whose page title is wrong. */
async function reachForm(): Promise<boolean> {
  return reachSetupForm(kit, "memberA", kit.run.log);
}

/** One state record: counts and flags only. The dump is saved scrubbed (the typed value is never written). */
async function record(label: string, secrets: readonly string[]): Promise<{ focused: boolean; titleOn: boolean }> {
  const source = await browser.getPageSource();
  mkdirSync(ENC_DIR, { recursive: true });
  writeFileSync(join(ENC_DIR, `${label}.xml`), scrubSource(source, secrets), "utf8");
  const pw = source.match(/<android\.widget\.EditText[^>]*password="true"/g)?.length ?? 0;
  const focused = /<android\.widget\.EditText[^>]*password="true"[^>]*focused="true"/.test(source);
  const titleOn = source.includes(`text="${ON_PAGE}"`);
  const upcoming = source.includes('text="Upcoming"');
  const length = (await browser.$$('//android.widget.EditText[@password="true"]')).length;
  discLine(
    `d9 ${label}`,
    `password fields ${String(pw)} (elements ${String(length)}), focused ${String(focused)}, encryption title ${String(titleOn)}, Upcoming ${String(upcoming)}`,
    kit.run.log,
  );
  return { focused, titleOn };
}

describe("DISC d9 encrypted form typing", () => {
  it("A: chunked typing with a state record after each chunk", async () => {
    if (!(await reachForm())) {
      discStop(kit, "d9 A reach the form", "the lane 2 route to Set up encryption did not complete");
      return;
    }
    const pass = passphraseOf(23);
    const secrets = [pass];
    const first = (await browser.$$('//android.widget.EditText[@password="true"]'))[0];
    if (first === undefined) {
      discStop(kit, "d9 A first field", "no password field");
      return;
    }
    const fieldBox = await bringFieldAboveBar(kit.run.log);
    if (fieldBox === undefined) {
      discStop(kit, "d9 field above the bar", "the first field cannot be scrolled above the bottom bar");
      return;
    }
    await shell(
      `input tap ${String(Math.round((fieldBox[0] + fieldBox[2]) / 2))} ${String(Math.round((fieldBox[1] + fieldBox[3]) / 2))}`,
    );
    await record("d9-a-start", secrets);
    const chunks: string[] = [];
    for (let i = 0; i < pass.length; i += 4) chunks.push(pass.slice(i, i + 4));
    let typed = 0;
    for (const [i, chunk] of chunks.entries()) {
      let st = await record(`d9-a-before-chunk-${String(i + 1)}`, secrets);
      if (!st.focused) {
        const el = (await browser.$$('//android.widget.EditText[@password="true"]'))[0];
        if (el !== undefined) await el.click();
        discLine(
          `d9 A chunk ${String(i + 1)}`,
          "field not focused before typing: tapped it again (fresh bounds)",
          kit.run.log,
        );
        await sleep(800);
      }
      await typeByKeys(chunk);
      typed += chunk.length;
      await sleep(500);
      st = await record(`d9-a-after-chunk-${String(i + 1)}`, secrets);
      discLine(`d9 A typed so far`, `${String(typed)} of ${String(pass.length)} characters`, kit.run.log);
      if (!st.titleOn) {
        discStop(
          kit,
          `d9 A after chunk ${String(i + 1)}`,
          "the encryption title left the page; typing stops here (no retry)",
        );
        return;
      }
    }
  });

  it("B: one input text call with an alphanumeric passphrase", async () => {
    if (!(await reachForm())) {
      discStop(kit, "d9 B reach the form", "the lane 2 route to Set up encryption did not complete");
      return;
    }
    const pass = passphraseAlnum(23);
    const secrets = [pass];
    const first = (await browser.$$('//android.widget.EditText[@password="true"]'))[0];
    if (first === undefined) {
      discStop(kit, "d9 B first field", "no password field");
      return;
    }
    const fieldBox = await bringFieldAboveBar(kit.run.log);
    if (fieldBox === undefined) {
      discStop(kit, "d9 field above the bar", "the first field cannot be scrolled above the bottom bar");
      return;
    }
    await shell(
      `input tap ${String(Math.round((fieldBox[0] + fieldBox[2]) / 2))} ${String(Math.round((fieldBox[1] + fieldBox[3]) / 2))}`,
    );
    await sleep(800);
    await shell(`input text ${pass}`);
    await sleep(1000);
    const st = await record("d9-b-after-input-text", secrets);
    discLine("d9 B result", `encryption title still on the page: ${String(st.titleOn)}`, kit.run.log);
  });
  it("C: focus proof, one digit (not a shortcut) then one letter that is a shortcut", async () => {
    if (!(await reachForm())) {
      discStop(kit, "d9 C reach the form", "the shared route did not complete");
      return;
    }
    const secrets: string[] = [];
    const first = (await browser.$$('//android.widget.EditText[@password="true"]'))[0];
    if (first === undefined) {
      discStop(kit, "d9 C first field", "no password field");
      return;
    }
    const fieldBox = await bringFieldAboveBar(kit.run.log);
    if (fieldBox === undefined) {
      discStop(kit, "d9 field above the bar", "the first field cannot be scrolled above the bottom bar");
      return;
    }
    await shell(
      `input tap ${String(Math.round((fieldBox[0] + fieldBox[2]) / 2))} ${String(Math.round((fieldBox[1] + fieldBox[3]) / 2))}`,
    );
    await sleep(800);
    const focused0 = (await record("d9-c-focused-before-typing", secrets)).focused;
    discLine("d9 C focus proof before typing", String(focused0), kit.run.log);
    // One digit: KEYCODE_7 (14). Digits are not shortcuts in the web app (web/src/lib/shortcuts.ts has no digit keys).
    await shell("input keyevent 14");
    await sleep(800);
    const afterDigit = await record("d9-c-after-digit", secrets);
    discLine(
      "d9 C after one digit: focused and title on the form",
      `${String(afterDigit.focused)} / ${String(afterDigit.titleOn)}`,
      kit.run.log,
    );
    // One letter that IS a shortcut prefix: KEYCODE_G (35) ('g' starts the 'g u' Upcoming sequence).
    await shell("input keyevent 35");
    await sleep(800);
    const afterLetter = await record("d9-c-after-letter-g", secrets);
    discLine(
      "d9 C after one shortcut letter: focused and title on the form",
      `${String(afterLetter.focused)} / ${String(afterLetter.titleOn)}`,
      kit.run.log,
    );
    discLine(
      "d9 C verdict basis",
      "a digit keeps the field and the form; a shortcut letter that leaves the form is the shortcut handler reaching the page (the cause is not proven until the two results differ)",
      kit.run.log,
    );
  });
});
