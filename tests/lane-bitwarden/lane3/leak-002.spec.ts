import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { FIXTURE_PACKAGES } from "../../../src/fixtures/fixture-app.js";
import type { VwSession } from "../../../src/mobile/bitwarden/vw-api.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { expectDefect } from "../../../src/mobile/artefact/known-bug.js";
import { textContains } from "../../../src/mobile/bitwarden/flows.js";
import { copyControls } from "../../../src/mobile/bitwarden/mask-audit.js";
import { BW } from "../../../src/mobile/bitwarden/screens.js";
import { shell } from "../../../src/oracles/adb.js";
import type { ClipVerdict } from "../../../src/oracles/clip.js";
import { makeEnv, sweepSeeded } from "../support.js";
import { installFixtures } from "./autofill-common.js";
import { loadHarnessCrypto } from "../../../src/mobile/bitwarden/vw-crypto.js";
import {
  assertSenderEvidence,
  clearLogcat,
  leakSecrets,
  noter,
  pause,
  readClipFromFixture,
  recordFixtureBuildCheck,
  runDir,
  saveDump,
  seedLeakLogin,
  senderEvidence,
  verdictWords,
  waitVaultTitle,
} from "./support.js";

/**
 * P3-BW-LEAK-002: clipboard sensitive flag for every field type, and the clear after the kill (lane 3, promoted from discovery
 * job g). Regression guard, expected protected. Oracle, as in the case list: each clip carries IS_SENSITIVE=true (read by the
 * fixture's ClipReaderActivity while it has focus, see its header), and the clipboard is empty about 10 s later, in the normal
 * run and after a force-stop inside the window.
 *
 * Fields: the password (the proven lane 2 control, LoginCopyPasswordButton), and the username, TOTP, hidden field and note, each
 * copied ONLY through a copy control whose exact label is in the same item view's dump. A field with no single dump-proven control
 * is reported NOT RUN in the notes and is not asserted: the case stays PARTIAL for that field, and says so.
 *
 * The seeded login carries every field (seedLeakLogin, 16-byte TOTP seed). The clear-after is set to 10 seconds with the lane 2
 * selectors. Every screen change waits with the vault screen wait (waitVaultTitle), which accepts the root or the Logins list.
 */

const caseId = "P3-BW-LEAK-002";
const env = makeEnv();
const { client, flows, seed, app } = env;
const dir = runDir("leak-002");
const note = noter(dir);
const s = leakSecrets(env.runId, "leak002");
const scrub = [s.pw, s.user, s.hidden, s.note, s.totp, seed.masterPassword];

/** A copy control for one field, by its label in the dump. Exactly one clickable match, or none (the field is NOT RUN). */
function pick(xml: string, pattern: RegExp): string | undefined {
  const hits = copyControls(xml).filter((c) => c.clickable && pattern.test(c.label));
  return hits.length === 1 ? hits[0]?.label : undefined;
}

/** Whether a stored EncString decrypts with the account key to the expected text. Returns a verdict, never the text. */
async function storedMatches(encrypted: string | undefined, key: Buffer, expected: string): Promise<string> {
  if (encrypted === undefined) return "absent";
  try {
    const crypto = await loadHarnessCrypto();
    return crypto.decryptEncString(encrypted, key).toString("utf8") === expected
      ? "decrypts to the seeded text"
      : "decrypts to a different text";
  } catch {
    return "does not decrypt";
  }
}

/** The custom fields the server stores for a cipher: the count and each type (0 text, 1 hidden). Names and values are never printed. */
function storedFieldSummary(text: string): string {
  const body = JSON.parse(text) as { fields?: unknown };
  if (!Array.isArray(body.fields)) return "no fields array";
  const types = body.fields.map((f: { type?: unknown }) => String(f.type));
  return `${String(types.length)} custom field(s), types [${types.join(",")}]`;
}

/** The item view's scroll container from the dump: the first node with scrollable="true", as [left, top, right, bottom]. */
function scrollBox(xml: string): [number, number, number, number] | undefined {
  const m = /<[\w.]+ [^>]*scrollable="true"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(xml);
  if (m === null) return undefined;
  return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
}

const FIELDS: ReadonlyArray<{ field: string; pattern: RegExp }> = [
  { field: "username", pattern: /username|user name/i },
  { field: "totp", pattern: /totp|authenticator|one-time|verification/i },
  { field: "hidden", pattern: new RegExp(s.hiddenName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") },
  { field: "note", pattern: /\bnote/i },
];

function sensitiveTrue(v: ClipVerdict): boolean {
  return v.kind === "sensitive" && v.value;
}

/** Back on the item view: the app's launcher activity resumes its task, or the item is opened again from the vault screen. */
async function backToItem(): Promise<void> {
  await shell(`am start -n ${app.appPackage}/${app.appActivity}`);
  await pause(2_000);
  if (
    await browser
      .$(BW.itemViewTitle)
      .isDisplayed()
      .catch(() => false)
  )
    return;
  await flows.tap("vault tab", BW.vaultTab);
  await waitVaultTitle();
  await flows.waitItemListed(s.name);
  await flows.tap("open item", textContains(s.name));
  await flows.waitItemView();
}

void describe(`${caseId} the clipboard flag and the clear, per field, and after the kill (regression guard)`, () => {
  let session: VwSession | undefined;

  before(async () => {
    // The clip reader lives in the sender package: install it, and record the build's proof and the sender's evidence first.
    await installFixtures([FIXTURE_PACKAGES.sender]);
    recordFixtureBuildCheck(dir);
    assertSenderEvidence(await senderEvidence(dir));
  });

  after(async () => {
    await sweepSeeded(env, caseId);
  });

  void it("seeds the login, sets the clear to 10 seconds, and reaches the item", async () => {
    session = await env.session(seed.email, seed.masterPassword);
    const cipherId = await seedLeakLogin(client, session, s);
    // The server's copy of the seeded item: how many custom fields it stored and their types (never the values). Separates a
    // seeding gap from an item view that does not render the field.
    const stored = await client.rawCipher(session, "GET", cipherId);
    note(`seeded cipher on the server: GET status ${String(stored.status)}, ${storedFieldSummary(stored.text)}`);
    // Whether the stored name and value decrypt with the account key to the seeded text (verdicts only, never the text): a field the
    // app cannot decrypt is dropped from its view, so this separates a seed fault from the item view.
    const body = JSON.parse(stored.text) as {
      name?: string;
      fields?: { type?: number; name?: string; value?: string }[];
    };
    const field = body.fields?.[0];
    note(
      `seeded item name: ${await storedMatches(body.name, session.userKey, s.name)}; seeded field (type ${String(field?.type)}): name ${await storedMatches(field?.name, session.userKey, s.hiddenName)}, value ${await storedMatches(field?.value, session.userKey, s.hidden)}`,
    );
    await flows.signIn(seed.email, env.launch);
    await flows.waitVaultList();
    await flows.waitItemListed(s.name);
    await flows.openOtherSettings();
    await flows.tap("clear clipboard chooser", BW.clearClipboardChooser);
    await flows.tap("ten seconds", BW.clipboardTenSeconds);
    // The setting is applied only if the Other row now names the chosen value (the app's own label, read from the page), not just
    // because the row was tapped. The round 10 run shows the label "10 seconds. Clear clipboard" on that page.
    await waitReady(
      browser,
      async () =>
        browser
          .$('android=new UiSelector().description("10 seconds. Clear clipboard")')
          .isDisplayed()
          .catch(() => false),
      { what: "clear clipboard setting shows 10 seconds", timeoutMs: 10_000 },
    );
    // leaveToTabs stops on the tab bar (the Settings tab here): the vault tab is opened and the vault screen waited for.
    await flows.leaveToTabs();
    await flows.tap("vault tab", BW.vaultTab);
    await waitVaultTitle();
    await flows.waitItemListed(s.name);
    await flows.tap("open item", textContains(s.name));
    await flows.waitItemView();
    const xml = await flows.pageSource();
    saveDump(dir, "item-view-copy-controls.xml", xml, scrub);
    note(
      `copy controls on the item view (labels from the dump): ${
        copyControls(xml)
          .map((c) => `${c.label} clickable=${String(c.clickable)}`)
          .join(" | ") || "none"
      }`,
    );
  });

  void it("copies each field, reads the clip flag at the copy, and finds the clipboard empty 12 s later", async () => {
    if (session === undefined) throw new Error("the seeded login was not created (harness)");
    await backToItem();
    await clearLogcat();
    await flows.tap("copy password", BW.copyPassword);
    await pause(1_500);
    const atCopy = await readClipFromFixture();
    note(`password: clip at the copy ${verdictWords(atCopy.verdict)}`);
    assert.equal(sensitiveTrue(atCopy.verdict), true, "password: the clip does not carry IS_SENSITIVE=true");
    await pause(12_000);
    const later = await readClipFromFixture();
    note(`password: clip 12 s later ${verdictWords(later.verdict)}`);
    assert.equal(later.verdict.kind, "no-clip", "password: the clipboard still holds the copied value 12 s later");

    for (const { field, pattern } of FIELDS) {
      await backToItem();
      let xml = await flows.pageSource();
      let label = pick(xml, pattern);
      if (label === undefined) {
        // A custom field sits below the first screen of the item view (Notes is the last row on it). Scroll the item view's own
        // scroll container, read the dump again, and keep the control only if that dump has exactly one clickable match.
        const box = scrollBox(xml);
        if (box !== undefined) {
          const moved = await browser.execute("mobile: scrollGesture", {
            left: box[0],
            top: box[1],
            width: box[2] - box[0],
            height: box[3] - box[1],
            direction: "down",
            percent: 1,
          });
          await pause(800);
          xml = await flows.pageSource();
          saveDump(dir, `item-view-scrolled-${field}.xml`, xml, scrub);
          label = pick(xml, pattern);
          note(
            `${field}: scroll of the item view returned ${JSON.stringify(moved)}; the control is ${label === undefined ? "not in the scrolled dump" : `"${label}"`}`,
          );
        }
      }
      if (label === undefined) {
        note(
          `${field}: NOT RUN, no single dump-proven copy control on the item view (the case stays PARTIAL for this field)`,
        );
        continue;
      }
      const selector = `android=new UiSelector().description(${JSON.stringify(label)})`;
      if (
        !(await browser
          .$(selector)
          .isDisplayed()
          .catch(() => false))
      ) {
        note(`${field}: NOT RUN, the control named "${label}" is not on screen (scrolling is not part of this probe)`);
        continue;
      }
      await clearLogcat();
      await flows.tap(`copy ${field}`, selector);
      await pause(1_500);
      const copied = await readClipFromFixture();
      note(`${field}: clip at the copy ${verdictWords(copied.verdict)} (control "${label}")`);
      assert.equal(sensitiveTrue(copied.verdict), true, `${field}: the clip does not carry IS_SENSITIVE=true`);
      await backToItem();
      await pause(12_000);
      const after = await readClipFromFixture();
      note(`${field}: clip 12 s later ${verdictWords(after.verdict)}`);
      assert.equal(after.verdict.kind, "no-clip", `${field}: the clipboard still holds the copied value 12 s later`);
    }
  });

  void it("kill run: copy the password, force-stop the app inside the 10 s window, and find the clipboard empty 12 s later", async () => {
    if (session === undefined) throw new Error("the seeded login was not created (harness)");
    await backToItem();
    await clearLogcat();
    await flows.tap("copy password", BW.copyPassword);
    await pause(500);
    await shell(`am force-stop ${app.appPackage}`);
    note("force-stop issued 0.5 s after the copy, inside the 10 s window");
    await pause(12_000);
    const after = await readClipFromFixture();
    note(`kill: clip 12 s after the force-stop ${verdictWords(after.verdict)}`);
    // Known bug, two valid observations: runs 48085030593 and 48090329244 (both the kill row, with the reader focused from the
    // home screen). The labelled assertion must fail while the defect exists.
    await expectDefect(
      "P3-BW-BUG-004",
      "a copied password stays on the clipboard 12 s after the app is force-stopped inside the 10 s clear window (sensitive flag stays too). Runs 48085030593 and 48090329244 (job p3-bw-l3-leak-002)",
      () => {
        assert.equal(
          after.verdict.kind,
          "no-clip",
          "P3-BW-BUG-004: after the force-stop the clipboard still holds the copied value",
        );
        return Promise.resolve();
      },
      note,
    );
  });
});
