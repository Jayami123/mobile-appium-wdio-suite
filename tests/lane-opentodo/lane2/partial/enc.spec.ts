import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { browser } from "@wdio/globals";
import { shell } from "../../../../src/oracles/adb.js";
import { sentinelAbsent, sentinelPresent, holderNames } from "../../../../src/mobile/opentodo/data-scan.js";
import {
  closeKit,
  openApp,
  openKit,
  scanData,
  sleep,
  withCase,
  type Kit,
} from "../../../../src/mobile/opentodo/kit.js";
import { OTX } from "../../../../src/mobile/opentodo/lane1-screens.js";
import { OT } from "../../../../src/mobile/opentodo/screens.js";
import { sentinel } from "../../../../src/mobile/opentodo/sentinel.js";
import { waitReady } from "../../../../src/mobile/ready.js";
import { tapOn } from "../../../../src/mobile/typing.js";
import { addTaskInApp } from "../helpers.js";

/**
 * PARTIAL (accepted by the maintainer): P3-OT-MASVS-002 is not run in CI. This spec is kept as the evidence of how far it got.
 * Red in counted runs 1, 2 and 3 (47616476964, 47617296948, 47618080559). Exact last screen: the passphrase form with both password
 * fields filled and the "Next" button, after the click on "Next" (snapshot `passphrase-form`, then no acknowledgement checkbox appears
 * within 60 s). "Next does not advance": no root cause is proven. Open question, on BACKLOG: product or test.
 *
 * OpenTodo lane 2, former group ot-l2-enc: P3-OT-MASVS-002. memberA is on the device and turns on end-to-end encryption in the app
 * (docs/e2ee.md; web/src/app/EncryptionPanel.tsx: "Set up encryption", two passphrase fields of at least 12 characters,
 * "Next", an acknowledgement, "Turn on encryption", the recovery key, "I saved it", then "Lock this device"). The passphrase is
 * made here, typed masked and never logged. The harness is torn down by the job, so the encrypted account is not undone.
 * Documented: a locked device holds no key; an unlocked one holds plaintext (docs/e2ee.md). A plaintext hit when locked is a finding.
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

const text = (t: string): string => OTX.textContains(t);
const clickText = async (t: string, what: string): Promise<void> => {
  // A button below the viewport (keyboard up) is not in the page source: scroll a bounded number of times, then wait.
  for (let i = 0; i < 3 && !(await browser.$(text(t)).isDisplayed()); i += 1) {
    await shell("input swipe 160 320 160 170 300");
    await sleep(1000);
  }
  await waitReady(browser, async () => (await browser.$(text(t)).isDisplayed()) || undefined, {
    what: `${what} on screen`,
    timeoutMs: 30_000,
  });
  await browser.$(text(t)).click();
  await sleep(1500);
};

describe("P3-OT-MASVS-002 a locked encrypted account leaves no plaintext in the data directory", () => {
  it("turns encryption on, adds a sentinel, locks the device and scans for the plaintext", async () => {
    await withCase(kit, "P3-OT-MASVS-002", async (c) => {
      const title = sentinel(c.prefix, "enc");
      const passphrase = `p3ot-${randomBytes(9).toString("hex")}`;
      await openApp(browser, kit, "memberA");
      await browser.$(OT.openMenu).click();
      await sleep(1500);
      await tapOn(browser, OT.account(kit.seed.users.memberA.name), { ...kit.common, name: "account" });
      await tapOn(browser, OT.settingsMenuItem, { ...kit.common, name: "settings item" });
      await clickText("Account", "the Account section");
      await kit.run.snapshot(browser, "account-section");
      await clickText("End-to-end encryption", "the encryption page");
      await kit.run.snapshot(browser, "encryption-page");
      await clickText("Set up encryption", "Set up encryption");
      // The form is longer than the viewport once the keyboard is up (run 47616476964: only the first field was exposed), so
      // the first field is typed, then the page is scrolled until the second one is exposed.
      const passwordFields = async (): Promise<WebdriverIO.Element[]> => [
        ...(await browser.$$('//android.widget.EditText[@password="true"]')),
      ];
      await (await passwordFields())[0]?.setValue(passphrase);
      for (let i = 0; i < 4 && (await passwordFields()).length < 2; i += 1) {
        await shell("input swipe 160 320 160 170 300");
        await sleep(1200);
      }
      const fields = await passwordFields();
      assert.equal(fields.length, 2, "the passphrase form must have two password fields");
      await fields[1]?.setValue(passphrase);
      await kit.run.snapshot(browser, "passphrase-form");
      await clickText("Next", "Next");
      const box = await waitReady(
        browser,
        async () => {
          const found = await browser.$$("android.widget.CheckBox");
          return found.length > 0 ? found[0] : undefined;
        },
        { what: "the acknowledgement checkbox", timeoutMs: 60_000 },
      );
      await kit.run.snapshot(browser, "recovery-key-step");
      await box.click();
      await clickText("Turn on encryption", "Turn on encryption");
      await clickText("I saved it", "I saved it");
      await kit.run.snapshot(browser, "encryption-on");
      // Back to the task list to add the sentinel while the device is unlocked.
      await browser.$(OT.openMenu).isDisplayed();
      await tapOn(browser, OTX.destination("Inbox"), { ...kit.common, name: "Inbox" });
      await addTaskInApp(kit, title);
      await sleep(5000);
      const unlocked = await scanData(kit, [title]);
      const positive = sentinelPresent(unlocked, title);
      kit.run.log(
        `unlocked: sentinel in plaintext ${String(positive)}; holders [${holderNames(unlocked, title, kit.dataDir).join(", ")}]`,
      );
      assert.equal(positive, true, "positive control: the unlocked device must hold the sentinel in plaintext");
      // Lock this device: the Account section's encryption page.
      await browser.$(OT.openMenu).click();
      await sleep(1500);
      await tapOn(browser, OT.account(kit.seed.users.memberA.name), { ...kit.common, name: "account" });
      await tapOn(browser, OT.settingsMenuItem, { ...kit.common, name: "settings item" });
      await clickText("Account", "the Account section");
      await clickText("End-to-end encryption", "the encryption page");
      await clickText("Lock this device", "Lock this device");
      await kit.run.snapshot(browser, "locked");
      await sleep(10_000);
      const locked = await scanData(kit, [title]);
      kit.run.log(
        `locked: readable ${String(locked.readable)}, hits ${String(locked.hits.length)}, holders [${holderNames(locked, title, kit.dataDir).join(", ")}]`,
      );
      assert.equal(
        sentinelAbsent(locked),
        true,
        "FINDING: plaintext of the sentinel remains while the device is locked",
      );
    });
  });
});
