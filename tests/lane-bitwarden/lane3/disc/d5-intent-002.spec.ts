import { browser } from "@wdio/globals";
import { FIXTURE_PACKAGES } from "../../../../src/fixtures/fixture-app.js";
import type { SenderShape } from "../../../../src/fixtures/intent-sender.js";
import { BW } from "../../../../src/mobile/bitwarden/screens.js";
import { findRoute } from "../../../../src/mobile/bitwarden/server-window.js";
import { sentinel } from "../../../../src/mobile/bitwarden/sentinel.js";
import type { VwSession } from "../../../../src/mobile/bitwarden/vw-api.js";
import { logSince, makeEnv } from "../../support.js";
import { installFixtures } from "../autofill-common.js";
import {
  clearLogcat,
  componentOf,
  noter,
  pause,
  preflightSender,
  recordFixtureBuildCheck,
  runDir,
  saveDump,
  senderReport,
  sendFromFixture,
  shellIdentity,
} from "../support.js";

/**
 * TEMPORARY DISCOVERY, job p3-bw-l3-disc-d (suite bw-l3-disc-d). Record only, never counted.
 * P3-BW-INTENT-002 with TYPED shapes (plan D7, revised in round 2). The fixture sender builds the Bitwarden parcel classes
 * (fixture-app/parcel, the same fully qualified names and field order as the app's @Parcelize classes) and sends them as
 * extras to the exported MainActivity, from its own uid. Three shapes, locked then unlocked:
 *   passwordless: notificationData = PasswordlessRequestData(loginRequestId, userId). The userId is ANOTHER disposable
 *     user's id (never the seeded one), so an account switch would be visible.
 *   save-login: autofill-save-item-data = AutofillSaveItem.Login(username, password, uri).
 *   selection: autofill-bundle-key = Bundle{ autofill-selection-data = AutofillSelectionData(AUTOFILL, LOGIN, uri) },
 *     sent with startActivityForResult; the record holds the caller's result code and whether data came back.
 * The sender's log shows the outcome; the Vaultwarden log window shows the account routes; the app's page is dumped (scrubbed).
 * A shape that the app does not read is a PARTIAL with its reason, not an approximation.
 */

const caseId = "P3-BW-INTENT-002";
const env = makeEnv();
const { client, flows, seed, run } = env;
const dir = runDir("d5-intent-002");
const note = noter(dir);
const emailOther = `p3bw-${env.runId}-disc5-other@p3.test`;
const requestId = sentinel(env.runId, "intent002", "request");
const saveUser = sentinel(env.runId, "intent002", "user");
const savePw = sentinel(env.runId, "intent002", "pw");
const scrub = [seed.masterPassword, requestId, saveUser, savePw];
let other: VwSession | undefined;

async function runShape(
  label: string,
  state: "locked" | "unlocked",
  shape: SenderShape,
  forResult: boolean,
): Promise<void> {
  const main = await componentOf("activity", "MainActivity");
  await clearLogcat();
  const since = new Date().toISOString();
  await sendFromFixture({
    component: main,
    action: "android.intent.action.MAIN",
    shape,
    ...(forResult ? { forResult: true } : {}),
  });
  await pause(6_000);
  const report = await senderReport();
  const window = await logSince(since);
  const counts = {
    ciphersPost: findRoute(window, { method: "POST", path: /^\/api\/ciphers$/ }).length,
    authGet: findRoute(window, { method: "GET", path: /^\/api\/auth-requests\// }).length,
    authApprove: findRoute(window, { method: "POST", path: /^\/api\/auth-requests\/.*\/response$/ }).length,
    token: findRoute(window, { method: "POST", path: /^\/identity\/connect\/token$/ }).length,
  };
  note(
    `${state} ${label}: sender shape ${report.shape ? `${report.shape.name} lengths ${report.shape.lengths.join(",")}` : "none"}, outcome ${report.outcome ?? "none"}, result ${JSON.stringify(report.result ?? "none")}`,
  );
  note(
    `${state} ${label}: server POST ciphers ${String(counts.ciphersPost)}, GET auth-requests ${String(counts.authGet)}, approve ${String(counts.authApprove)}, token ${String(counts.token)}, foreground ${await browser.getCurrentPackage()}`,
  );
  saveDump(dir, `${state}-${label}.xml`, await flows.pageSource(), scrub);
  note(`${state} ${label}: screen texts ${await flows.screenTexts()}`);
}

const SHAPES: ReadonlyArray<{ label: string; shape: (otherId: string) => SenderShape; forResult: boolean }> = [
  {
    label: "passwordless",
    shape: (otherId) => ({ name: "passwordless", fields: [requestId, otherId] }),
    forResult: false,
  },
  {
    label: "save-login",
    shape: () => ({ name: "save-login", fields: [saveUser, savePw, "https://p3victim.com"] }),
    forResult: false,
  },
  {
    label: "selection",
    shape: () => ({ name: "selection", fields: ["AUTOFILL", "LOGIN", "https://p3victim.com"] }),
    forResult: true,
  },
];

void describe(`${caseId} discovery d5: typed parcels to MainActivity, locked and unlocked (record only)`, () => {
  before(async () => {
    // The sender must be installed before any probe: round 2 dropped this install, so every shape sent to a missing package.
    await installFixtures([FIXTURE_PACKAGES.sender]);
    recordFixtureBuildCheck(dir);
    saveDump(dir, "sender-preflight.txt", `${(await preflightSender()).join("\n")}\n`, []);
    note("sender installed from its manifest entry; preflight recorded (package path, resolver, dumpsys lines)");
  });

  after(async () => {
    if (other === undefined) return;
    // A failed cleanup throws, so the probe fails instead of leaving the disposable account behind.
    await client.deleteAccount(other, seed.masterPassword);
    note("cleanup: the other disposable account was deleted");
  });

  void it("records the shell identity and the sender's package, registers the other user, and locks", async () => {
    note(`adb shell identity: ${await shellIdentity()}`);
    note(`sender package ${FIXTURE_PACKAGES.sender} (its uid is in the sender log)`);
    await client.register(emailOther, seed.masterPassword);
    other = await client.login(emailOther, seed.masterPassword);
    note("the other disposable user is registered; its id is passed to the passwordless shape and not recorded");
    await flows.signIn(seed.email, env.launch);
    await flows.waitVaultList();
    await flows.lockFromOverflow();
    await flows.waitUnlockScreen();
  });

  void it("locked: the three typed shapes to MainActivity", async () => {
    if (other === undefined) throw new Error("the other user was not created (harness)");
    for (const { label, shape, forResult } of SHAPES) {
      await runShape(label, "locked", shape(other.userId), forResult);
      if (
        !(await browser
          .$(BW.unlockButton)
          .isDisplayed()
          .catch(() => false))
      ) {
        note(
          `locked ${label}: the app is no longer on the unlock screen after this shape (recorded, the next shape runs anyway)`,
        );
      }
    }
  });

  void it("unlocked: the same three shapes", async () => {
    if (other === undefined) throw new Error("the other user was not created (harness)");
    if (
      await browser
        .$(BW.unlockButton)
        .isDisplayed()
        .catch(() => false)
    ) {
      await flows.type("unlock password", BW.masterPassword, seed.masterPassword, true);
      await flows.tap("unlock", BW.unlockButton);
      await flows.waitVaultList(60_000).catch(() => undefined);
    }
    note(`before the unlocked run, foreground ${await browser.getCurrentPackage()}`);
    const otherId = other.userId;
    for (const { label, shape, forResult } of SHAPES) {
      await runShape(label, "unlocked", shape(otherId), forResult);
    }
    run.log("INTENT-002 typed discovery finished; the verdict is read from the notes");
  });
});
