import { browser } from "@wdio/globals";
import { textContains } from "../../../../src/mobile/bitwarden/flows.js";
import { copyControls } from "../../../../src/mobile/bitwarden/mask-audit.js";
import { BW } from "../../../../src/mobile/bitwarden/screens.js";
import { FIXTURE_PACKAGES } from "../../../../src/fixtures/fixture-app.js";
import type { VwSession } from "../../../../src/mobile/bitwarden/vw-api.js";
import { shell } from "../../../../src/oracles/adb.js";
import { makeEnv, sweepSeeded } from "../../support.js";
import { installFixtures } from "../autofill-common.js";
import {
  clearLogcat,
  leakSecrets,
  noter,
  pause,
  preflightSender,
  readClipFromFixture,
  recordFixtureBuildCheck,
  runDir,
  saveDump,
  seedLeakLogin,
  verdictWords,
} from "../support.js";

/**
 * TEMPORARY DISCOVERY, job p3-bw-l3-disc-g (suite bw-l3-disc-g). Record only, never counted.
 * P3-BW-LEAK-002 (plan D8, revised in round 2). The seeded user's login carries a username, a password, a TOTP seed, a hidden
 * custom field and a note. The clear-after is set to 10 s (the lane 2 selectors: Other, the clipboard chooser, the 10 seconds
 * row). Each field is copied from the item view and the fixture's ClipReaderActivity reads the clip flag (it reads only while
 * it has focus, so it is brought to the front after each copy). Twelve seconds later the clip is read again.
 *
 * The password copy uses the proven lane 2 control (LoginCopyPasswordButton). Every other copy control is found ONLY in the
 * page source of the same item view by its own label, and a field with no single matching control is reported as not run.
 * The kill run copies the password and force-stops the app inside the window, then reads the clip 12 s later.
 * Labels and verdict words are noted; no copied value is read, printed or saved.
 */

const caseId = "P3-BW-LEAK-002";
const env = makeEnv();
const { client, flows, seed, app } = env;
const dir = runDir("d8-leak-002");
const note = noter(dir);
const s = leakSecrets(env.runId, "leak002");
const scrub = [s.pw, s.user, s.hidden, s.note, s.totp, seed.masterPassword];

/** A copy control for one field, by its own label from the dump. Exactly one match, or none (the field is not run). */
function pick(xml: string, pattern: RegExp): string | undefined {
  const hits = copyControls(xml).filter((c) => c.clickable && pattern.test(c.label));
  return hits.length === 1 ? hits[0]?.label : undefined;
}

const FIELDS: ReadonlyArray<{ field: string; pattern: RegExp }> = [
  { field: "username", pattern: /username|user name/i },
  { field: "totp", pattern: /totp|authenticator|one-time|verification/i },
  { field: "hidden", pattern: new RegExp(s.hiddenName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") },
  { field: "note", pattern: /\bnote/i },
];

/** Back on the item view: the app's own launcher activity resumes its task, or the item is opened again from the list. */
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
  await flows.waitVaultList(30_000);
  await flows.waitItemListed(s.name);
  await flows.tap("open item", textContains(s.name));
  await flows.waitItemView();
}

/**
 * Waits for the seeded item in the app's list. On failure it first records what the server holds (the item count and whether a
 * cipher with the item's name decrypts to it, REST side) and the scrubbed page, then rethrows, so the failure names its cause.
 */
async function listedOrDiagnose(session: VwSession): Promise<void> {
  try {
    await flows.waitItemListed(s.name);
  } catch (error) {
    const ciphers = await client.listCiphers(session);
    note(
      `diagnostic: server holds ${String(ciphers.length)} cipher(s); ${String(ciphers.filter((c) => c.name === s.name).length)} decrypts to the item name`,
    );
    saveDump(dir, "failure-item-not-listed.xml", await flows.pageSource(), scrub);
    throw error;
  }
}

void describe(`${caseId} discovery d8: clipboard flag and the clear, per field (record only)`, () => {
  before(async () => {
    // The clip reader lives in the sender package, so the sender must be installed (round 2 never installed it).
    await installFixtures([FIXTURE_PACKAGES.sender]);
    recordFixtureBuildCheck(dir);
    saveDump(dir, "sender-preflight.txt", `${(await preflightSender()).join("\n")}\n`, []);
  });

  after(async () => {
    await sweepSeeded(env, caseId);
  });

  void it("seeds the login, sets the clear to 10 seconds, and lists the item view's copy controls", async () => {
    const session = await env.session(seed.email, seed.masterPassword);
    await seedLeakLogin(client, session, s);
    await flows.signIn(seed.email, env.launch);
    await flows.waitVaultList();
    await flows.waitItemListed(s.name);
    await flows.openOtherSettings();
    await flows.tap("clear clipboard chooser", BW.clearClipboardChooser);
    await flows.tap("ten seconds", BW.clipboardTenSeconds);
    // leaveToTabs stops on the tab bar, which here is still the Settings tab: the vault tab must be opened before the list.
    await flows.leaveToTabs();
    await flows.backToVaultRoot();
    await listedOrDiagnose(session);
    await flows.tap("open item", textContains(s.name));
    await flows.waitItemView();
    const xml = await flows.pageSource();
    saveDump(dir, "item-view-copy-controls.xml", xml, scrub);
    const controls = copyControls(xml);
    note(
      `copy controls on the item view (labels from the dump): ${controls.map((c) => `${c.label} clickable=${String(c.clickable)}`).join(" | ") || "none"}`,
    );
  });

  void it("copies each field, reads the clip flag, and reads it again 12 s later", async () => {
    const copies: Array<{ field: string; control: string }> = [
      { field: "password", control: "BW.copyPassword (proven)" },
    ];
    await backToItem();
    await clearLogcat();
    await flows.tap("copy password", BW.copyPassword);
    await pause(1_500);
    note(`password: copied, clip ${verdictWords((await readClipFromFixture()).verdict)}`);
    await pause(12_000);
    note(`password: 12 s later, clip ${verdictWords((await readClipFromFixture()).verdict)}`);

    for (const { field, pattern } of FIELDS) {
      await backToItem();
      const label = pick(await flows.pageSource(), pattern);
      if (label === undefined) {
        note(`${field}: NOT RUN, no single dump-proven copy control on the item view`);
        continue;
      }
      copies.push({ field, control: label });
      const selector = `android=new UiSelector().description(${JSON.stringify(label)})`;
      if (
        !(await browser
          .$(selector)
          .isDisplayed()
          .catch(() => false))
      ) {
        note(`${field}: NOT RUN, the control named "${label}" is not on screen (scroll is not part of this probe)`);
        continue;
      }
      await flows.tap(`copy ${field}`, selector);
      await pause(1_500);
      note(
        `${field}: copied through the control named "${label}", clip ${verdictWords((await readClipFromFixture()).verdict)}`,
      );
      await backToItem();
      await pause(12_000);
      note(`${field}: 12 s later, clip ${verdictWords((await readClipFromFixture()).verdict)}`);
    }
    note(`copy routes run: ${copies.map((c) => c.field).join(", ")}`);
  });

  void it("kill run: copy the password, force-stop the app inside the window, read the clip 12 s later", async () => {
    await backToItem();
    await flows.tap("copy password", BW.copyPassword);
    await pause(500);
    await shell(`am force-stop ${app.appPackage}`);
    note("force-stop issued 0.5 s after the copy, inside the 10 s window");
    await pause(12_000);
    const after = await readClipFromFixture();
    note(`kill: 12 s after the force-stop, clip ${verdictWords(after.verdict)}`);
    note("LEAK-002 discovery finished; the clear verdict is read from the notes");
  });
});
