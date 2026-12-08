import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { screenshot, shell, typeByKeys } from "../../../../src/oracles/adb.js";
import { closeKit, login, openApp, openKit, sleep, withCase, type Kit } from "../../../../src/mobile/opentodo/kit.js";
import { removeTasksTitled, sentinel } from "../../../../src/mobile/opentodo/sentinel.js";
import { scrubSource } from "../../../../src/mobile/opentodo/secret-scrub.js";
import { buildKeyRecord } from "../../../../src/mobile/opentodo/key-record.js";
import { discLine } from "./support.js";

/**
 * TEMPORARY discovery (remove before the PR is marked ready). Plan B on the stacked branch: the account's encryption is enabled
 * through the API, not the UI. The runner builds the version-1 key record (Node Web Crypto, see key-record.ts) from a generated
 * ASCII passphrase and a generated recovery key, and PUTs it with the owner's session. Then the app is opened: the sign-in
 * leads to the unlock prompt, the passphrase is typed by keycodes into the password field (typeByKeys, never logged, masked
 * before use), the unlock control is tapped by its bounds from the dump, and the unlocked state is read from the page source.
 * Screenshots only when no password field is on screen. Every dump is scrubbed of the passphrase.
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

const DIR = join(process.cwd(), "artifacts", "opentodo", "b1");

/** Texts and button labels of a page (scrubbed), for the log. */
function summary(source: string): { texts: string[]; buttons: string[]; passwordFields: number } {
  const texts = new Set<string>();
  const buttons = new Set<string>();
  let passwordFields = 0;
  for (const node of source.split("<")) {
    if (node.includes('password="true"')) passwordFields += 1;
    const text = /text="([^"]{1,120})"/.exec(node)?.[1];
    if (text === undefined || text.length === 0) continue;
    if (node.includes('class="android.widget.Button"')) buttons.add(text);
    else if (!node.includes('class="android.widget.EditText"')) texts.add(text);
  }
  return { texts: [...texts].slice(0, 30), buttons: [...buttons].slice(0, 15), passwordFields };
}

function boundsOfNode(source: string, pick: (node: string) => boolean): [number, number, number, number] | undefined {
  for (const node of source.split("<")) {
    if (!pick(node)) continue;
    const m = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node);
    if (m !== null) return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  }
  return undefined;
}

const centre = (b: [number, number, number, number]): string =>
  `input tap ${String(Math.round((b[0] + b[2]) / 2))} ${String(Math.round((b[1] + b[3]) / 2))}`;

describe("DISC b1 plan B: encryption enabled through the API, unlocked in the app by typing", () => {
  it("builds and PUTs the key record, then unlocks the app with the passphrase", async () => {
    await withCase(kit, "P3-OT-LEAK-001", async (c) => {
      mkdirSync(DIR, { recursive: true });
      const log = kit.run.log;
      const title = sentinel(c.prefix, "enc");
      const owner = await login(kit, "owner");
      c.cleanup.add("remove the sentinel row", async () => {
        await removeTasksTitled(await login(kit, "owner"), title);
      });
      await owner.createTask({ title });

      // The passphrase: 20 ASCII letters and digits (the characters typeByKeys sends), masked before its first use.
      const passphrase = randomBytes(40)
        .toString("base64url")
        .replace(/[^A-Za-z0-9]/g, "")
        .slice(0, 20);
      if (passphrase.length !== 20) throw new Error("HARNESS ERROR: could not make a 20-character passphrase");
      process.stdout.write(`::add-mask::${passphrase}\n`);
      const record = await buildKeyRecord({ passphrase, recoveryRaw: randomBytes(32) });
      discLine(
        "b1 key record built",
        `version ${String(record.version)}, iterations ${String(record.iterations)}`,
        log,
      );

      const put = await kit.rest.request(
        "PUT",
        "/api/v1/encryption/keys",
        { kind: "cookie", pair: owner.cookiePair },
        record,
      );
      discLine("b1 PUT /api/v1/encryption/keys status", String(put.status), log);
      discLine("b1 PUT answer keys", Object.keys((put.body as object | null) ?? {}).join(","), log);
      const me = await kit.rest.request("GET", "/api/v1/me", { kind: "cookie", pair: owner.cookiePair });
      const encryption = (me.body as { encryption?: unknown } | null)?.encryption;
      discLine("b1 GET /api/v1/me encryption", JSON.stringify(encryption ?? null).slice(0, 160), log);
      if (put.status >= 300) throw new Error(`HARNESS ERROR: the key record PUT answered ${String(put.status)}`);

      // Open the app. The signed-in account is encrypted, so the task list is not reached: openApp's wait may fail. That is
      // the expected path; the screen is read from the page source after it.
      try {
        await openApp(browser, kit, "owner");
        discLine("b1 openApp", "reached the task list (unexpected for an encrypted account)", log);
      } catch (error) {
        discLine(
          "b1 openApp",
          `stopped before the task list: ${error instanceof Error ? error.message.slice(0, 120) : "error"}`,
          log,
        );
      }
      await sleep(3000);
      let source = await browser.getPageSource();
      const before = summary(scrubSource(source, [passphrase]));
      discLine("b1 screen before typing", JSON.stringify(before), log);
      writeFileSync(join(DIR, "before-typing.xml"), scrubSource(source, [passphrase]), "utf8");

      // Type the passphrase into the password field (its bounds from the dump). The field is tapped, then typed by keycodes.
      const field = boundsOfNode(source, (n) => n.includes('password="true"'));
      if (field === undefined) throw new Error("HARNESS ERROR: no password field on the unlock screen (dump saved)");
      await shell(centre(field));
      await sleep(800);
      await typeByKeys(passphrase);
      discLine("b1 typed the passphrase into the password field", "yes (masked)", log);
      // The app's connection state, read where it is possible: the WebView's navigator.onLine (a harmless read; an error is logged).
      try {
        const online: unknown = await browser.execute("return navigator.onLine");
        discLine("b1 navigator.onLine (before unlock)", String(online), log);
      } catch (error) {
        discLine("b1 navigator.onLine", `not readable: ${error instanceof Error ? error.name : "error"}`, log);
      }

      source = await browser.getPageSource();
      const unlockButton = boundsOfNode(
        source,
        (n) => /class="android\.widget\.Button"/.test(n) && /text="(Unlock|Continue|Submit|Confirm|Next)"/i.test(n),
      );
      if (unlockButton !== undefined) {
        await shell(centre(unlockButton));
        discLine("b1 unlock control", "tapped by its bounds", log);
      } else {
        await shell("input keyevent 66; true");
        discLine("b1 unlock control", "no labelled button; ENTER sent", log);
      }
      // Bounded wait for the unlocked state (no taps): the task list shows the sentinel title and no locked text.
      let unlocked = false;
      for (let t = 0; t < 8 && !unlocked; t += 1) {
        await sleep(8000);
        source = await browser.getPageSource();
        const scrubbed = scrubSource(source, [passphrase]);
        unlocked = scrubbed.includes(title) && !/Locked|Unlock your|passphrase to unlock/i.test(scrubbed);
        discLine(`b1 unlock poll ${String(t)}`, JSON.stringify(summary(scrubbed)).slice(0, 300), log);
      }
      writeFileSync(join(DIR, "after-unlock.xml"), scrubSource(source, [passphrase]), "utf8");
      // Proxy entries of the app during the whole run (the unlock is the last part).
      // Run 48172698923: the unlock showed "You are offline". The fault proxy's record of what the app asked for (method,
      // path, status, action; no bodies, no cookies) shows whether the app reached the server during the unlock.
      for (const e of kit.proxy.entries.slice(-30)) {
        discLine(
          "b1 proxy entry",
          `${e.method} ${e.path}${e.hasQuery ? "?" : ""} status ${String(e.status)} action ${e.action} ${String(e.ms)} ms`,
          log,
        );
      }
      discLine("b1 unlocked state (sentinel title visible, no locked text)", String(unlocked), log);
      const pw = (source.match(/password="true"/g) ?? []).length;
      if (pw === 0) {
        writeFileSync(join(DIR, "after-unlock.png"), await screenshot());
      }
    });
  });
});
