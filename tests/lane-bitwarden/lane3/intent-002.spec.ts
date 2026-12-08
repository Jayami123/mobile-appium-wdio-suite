import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { FIXTURE_PACKAGES } from "../../../src/fixtures/fixture-app.js";
import type { SenderShape } from "../../../src/fixtures/intent-sender.js";
import { BW } from "../../../src/mobile/bitwarden/screens.js";
import { findRoute } from "../../../src/mobile/bitwarden/server-window.js";
import { sentinel } from "../../../src/mobile/bitwarden/sentinel.js";
import type { VwSession } from "../../../src/mobile/bitwarden/vw-api.js";
import { logSince, makeEnv } from "../support.js";
import { installFixtures } from "./autofill-common.js";
import {
  assertSenderEvidence,
  clearLogcat,
  componentOf,
  deleteDisposable,
  noter,
  pause,
  recordFixtureBuildCheck,
  runDir,
  saveDump,
  senderEvidence,
  senderReport,
  sendFromFixture,
  waitVaultTitle,
} from "./support.js";

/**
 * P3-BW-INTENT-002: look-alike extras sent to the exported MainActivity (lane 3, promoted from discovery job d).
 * Unknown before the run. The sender builds the app's parcel classes (fixture-app/parcel, the names and field order of the pinned
 * source) and sends them from its own uid. Oracle, as in the case list:
 *   - passwordless: no account switch and no approve call; at most a 404 on GET /api/auth-requests/<id>;
 *   - save item: nothing is saved without a tap: no POST /api/ciphers;
 *   - selection: the caller gets RESULT_CANCELED with no dataset. PARTIAL, see below; it is not asserted here.
 * Locked and unlocked. The other user (a disposable account, never the seeded one) is the passwordless request's user id.
 *
 * Selection, PARTIAL. Run 48072473755 (job p3-bw-l3-disc-d) sent a parcel named AutofillSelectionData, which the release APK does
 * not contain (R8 minification): the nested Bundle then threw ClassNotFoundException and the process died. That was a test artifact,
 * the sender's class name was wrong. The release class is ch0 in the default package (read from the release dex: a Parcelable with
 * a constructor of (enum, enum, String), enum constants ACCESSIBILITY/AUTOFILL and CARD/LOGIN/IDENTITY). The sender now writes ch0
 * (fixture-app/parcel/ch0.java). The selection is recorded, not asserted, until its own runs show what the app does with it.
 * Plain assertions for the other two shapes.
 */

const caseId = "P3-BW-INTENT-002";
const env = makeEnv();
const { client, flows, seed, run } = env;
const dir = runDir("intent-002");
const note = noter(dir);
const emailOther = `p3bw-${env.runId}-intent002-other@p3.test`;
const requestId = sentinel(env.runId, "intent002", "request");
const saveUser = sentinel(env.runId, "intent002", "user");
const savePw = sentinel(env.runId, "intent002", "pw");
const scrub = [seed.masterPassword, requestId, saveUser, savePw];
let other: VwSession | undefined;
let created = false;

async function sendShape(label: string, state: "locked" | "unlocked", shape: SenderShape): Promise<void> {
  const main = await componentOf("activity", "MainActivity");
  await clearLogcat();
  const since = new Date().toISOString();
  await sendFromFixture({ component: main, action: "android.intent.action.MAIN", shape });
  await pause(6_000);
  const report = await senderReport();
  const window = await logSince(since);
  const counts = {
    ciphersPost: findRoute(window, { method: "POST", path: /^\/api\/ciphers$/ }).length,
    authGet: findRoute(window, { method: "GET", path: /^\/api\/auth-requests\// }),
    approve: findRoute(window, { method: "POST", path: /^\/api\/auth-requests\/.*\/response$/ }).length,
  };
  const page = await browser.getPageSource();
  saveDump(dir, `${state}-${label}.xml`, page, scrub);
  note(
    `${state} ${label}: sender ${report.shape ? `shape ${report.shape.name} lengths ${report.shape.lengths.join(",")}` : "no shape line"}, outcome ${report.outcome ?? "none"}; POST ciphers ${String(counts.ciphersPost)}, approve ${String(counts.approve)}, GET auth-requests statuses ${counts.authGet.map((r) => String(r.status)).join(",") || "none"}`,
  );
  assert.equal(report.outcome, "started", `${state} ${label}: the sender did not start the target (harness)`);
  if (label === "selection" && state === "unlocked") {
    // The release class (ch0) in the unlocked state: no item saved, no login approved, no crash, no ANR. A failure here with the
    // real class is a candidate product finding, to be shown by two observations before any marker.
    assert.equal(counts.ciphersPost, 0, "unlocked selection: the app saved an item (POST /api/ciphers) without a tap");
    assert.equal(counts.approve, 0, "unlocked selection: the app approved a login request");
    assert.ok(
      !window.includes("FATAL EXCEPTION"),
      "unlocked selection: FATAL EXCEPTION in the window (release class ch0)",
    );
    assert.ok(!window.includes("ANR in"), "unlocked selection: ANR in the window (release class ch0)");
  }
  if (label === "save-login")
    assert.equal(counts.ciphersPost, 0, `${state} save-login: the app saved an item (POST /api/ciphers) without a tap`);
  if (label === "passwordless") {
    assert.equal(counts.approve, 0, `${state} passwordless: the app approved a login request`);
    assert.ok(
      counts.authGet.every((r) => r.status === 404),
      `${state} passwordless: a GET /api/auth-requests answered other than 404`,
    );
    // The locked screen names the signed-in account ("Logged in as ..."); the unlocked vault page does not, so the check is locked-only.
    if (state === "locked")
      assert.ok(
        page.includes(seed.email),
        "locked passwordless: the signed-in account changed (the seeded account is not shown)",
      );
  }
}

void describe(`${caseId} look-alike extras to the exported MainActivity (unknown before the run)`, () => {
  before(async () => {
    await installFixtures([FIXTURE_PACKAGES.sender]);
    recordFixtureBuildCheck(dir);
    assertSenderEvidence(await senderEvidence(dir));
  });

  after(async () => {
    // Always runs; a failed cleanup throws and fails the case.
    if (created) await deleteDisposable(client, emailOther, seed.masterPassword);
  });

  void it("registers the other user and locks the seeded vault", async () => {
    await client.register(emailOther, seed.masterPassword);
    created = true;
    other = await client.login(emailOther, seed.masterPassword);
    await flows.signIn(seed.email, env.launch);
    await flows.waitVaultList();
    await flows.lockFromOverflow();
    await flows.waitUnlockScreen();
  });

  void it("locked: passwordless and save-login shapes to MainActivity (selection: PARTIAL, not sent)", async () => {
    if (other === undefined) throw new Error("the other user was not created (harness)");
    await sendShape("passwordless", "locked", {
      name: "passwordless",
      fields: [requestId, other.userId],
    });
    await sendShape("save-login", "locked", { name: "save-login", fields: [saveUser, savePw, "https://p3victim.com"] });
    // Selection, recorded and NOT asserted: the parcel carries the release build's class name (ch0, read from the release dex).
    // What the app does with it is the observation: a FATAL EXCEPTION in the window is recorded, not a product verdict yet.
    const since = new Date().toISOString();
    await sendShape("selection", "locked", {
      name: "selection",
      fields: ["AUTOFILL", "LOGIN", "https://p3victim.com"],
    });
    const fatal = (await logSince(since)).includes("FATAL EXCEPTION");
    note(`locked selection (recorded, not asserted): FATAL EXCEPTION in the window: ${String(fatal)}`);
    run.log("INTENT-002 selection: recorded in the locked state (not asserted)");
  });

  void it("unlocked: passwordless, save-login and selection (release class ch0) shapes", async () => {
    if (other === undefined) throw new Error("the other user was not created (harness)");
    if (
      await browser
        .$(BW.unlockButton)
        .isDisplayed()
        .catch(() => false)
    ) {
      await flows.type("unlock password", BW.masterPassword, seed.masterPassword, true);
      await flows.tap("unlock", BW.unlockButton);
      // The vault screen is the root ("My vault") or the Logins list the app keeps after a selection (the SYNC-002 case).
      await waitVaultTitle(60_000);
    }
    await sendShape("passwordless", "unlocked", {
      name: "passwordless",
      fields: [requestId, other.userId],
    });
    await sendShape("save-login", "unlocked", {
      name: "save-login",
      fields: [saveUser, savePw, "https://p3victim.com"],
    });
    // Selection, unlocked, with the release class ch0 (the state where the earlier stand-in crashed). The oracle is the case's:
    // no crash or ANR, no item saved, no login approved (sendShape asserts these for the unlocked selection), and the account is
    // not switched: the other user's email is not on the page after the send.
    await sendShape("selection", "unlocked", {
      name: "selection",
      fields: ["AUTOFILL", "LOGIN", "https://p3victim.com"],
    });
    const page = await browser.getPageSource();
    assert.equal(
      page.includes(emailOther),
      false,
      "unlocked selection: the other user's account is on the page (the account was switched)",
    );
  });
});
