import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { FIXTURE_PACKAGES } from "../../../src/fixtures/fixture-app.js";
import type { SenderSpec } from "../../../src/fixtures/intent-sender.js";
import { findRoute } from "../../../src/mobile/bitwarden/server-window.js";
import { BW } from "../../../src/mobile/bitwarden/screens.js";
import { base32Decode, totp, waitForFreshStepMs } from "../../../src/mobile/bitwarden/totp.js";
import { logSince, makeEnv } from "../support.js";
import { expectDefect } from "../../../src/mobile/artefact/known-bug.js";
import { installFixtures } from "./autofill-common.js";
import {
  clearLogcat,
  componentOf,
  deleteDisposable,
  dismissAlertFromDump,
  noter,
  pause,
  runDir,
  saveDump,
  assertSenderEvidence,
  recordFixtureBuildCheck,
  senderEvidence,
  sendFromFixture,
  waitTwoStepOrAlert,
} from "./support.js";

/**
 * P3-BW-INTENT-001: a callback sent early is replayed into a later 2FA login (lane 3, promoted from discovery job a).
 * Plausible finding. Oracle, as in the case list:
 *   - control (nothing sent first): exactly one /identity/connect/token request (the password grant, 400 two-factor required) until
 *     a code is typed, and the two-step code field is empty;
 *   - attack (YubiKey-shaped token, Duo code/state link, WebAuthn link sent through the fixture sender, then the same login): there
 *     must still be exactly one token request, and no code is in the field. A second request with no code typed is a PRODUCT BUG;
 *   - SSO callback sent the same way must NOT replay (expected protected): exactly one token request.
 * Each run is a fresh disposable TOTP user (never the seeded account). The callbacks reach the app's own channels before the login
 * (env.launch clears the data first; the login does not restart the process, so the queued results survive).
 *
 * Plain assertions: the discovery run (CI run 48072473755, job p3-bw-l3-disc-a) is the first observation. The known-bug marker is
 * added only after this spec's own red run (maintainer decision).
 */

const caseId = "P3-BW-INTENT-001";
const env = makeEnv();
const { client, flows, seed } = env;
const dir = runDir("intent-001");
const note = noter(dir);
const email = `p3bw-${env.runId}-intent001@p3.test`;
const pw = seed.masterPassword;
/** 44 modhex characters (YubiKey OTP length), not a real OTP. */
const YUBI_TOKEN = "cbdefghijklnrtuv".repeat(3).slice(0, 44);
const VIEW = "android.intent.action.VIEW";

async function freshCode(key: string): Promise<string> {
  const wait = waitForFreshStepMs(Date.now());
  if (wait > 0) await pause(wait);
  return totp(base32Decode(key), Date.now());
}

interface Observation {
  readonly state: "field" | "alert";
  readonly alertText: string;
  readonly tokens: number;
  readonly statuses: string;
  readonly fieldLength: number;
}

async function observe(label: string, since: string): Promise<Observation> {
  const state = await waitTwoStepOrAlert(60_000);
  let alertText = "";
  if (state === "alert") alertText = await dismissAlertFromDump(dir, `${label}-alert.xml`);
  await pause(2_000);
  const tokens = findRoute(await logSince(since), { method: "POST", path: /^\/identity\/connect\/token$/ });
  const field = await browser
    .$(BW.twoStepCode)
    .getText()
    .catch(() => "");
  saveDump(dir, `${label}-after.xml`, await browser.getPageSource(), [pw]);
  const obs: Observation = {
    state,
    alertText: alertText.replace(/\s+/g, " ").slice(0, 120),
    tokens: tokens.length,
    statuses: tokens.map((t) => String(t.status)).join(",") || "none",
    fieldLength: field.length,
  };
  note(
    `${label}: screen ${obs.state}, alert "${obs.alertText}", token requests ${String(obs.tokens)} (${obs.statuses}), code field length ${String(obs.fieldLength)} (value not recorded)`,
  );
  return obs;
}

void describe(`${caseId} a callback sent early is replayed into the two-step login (plausible finding)`, () => {
  let created = false;
  let totpKey: string | undefined;

  before(async () => {
    await installFixtures([FIXTURE_PACKAGES.sender]);
    recordFixtureBuildCheck(dir);
    assertSenderEvidence(await senderEvidence(dir));
  });

  after(async () => {
    // Always runs; a failed cleanup throws and fails the case.
    if (created) await deleteDisposable(client, email, pw, undefined, totpKey);
  });

  void it("control: with nothing sent first, one token request (400) and an empty code field", async () => {
    await client.register(email, pw);
    created = true;
    const session = await client.login(email, pw);
    const { key, verificationToken } = await client.authenticatorKey(session, pw);
    totpKey = key;
    assert.equal(
      await client.enableAuthenticator(session, key, await freshCode(key), verificationToken),
      200,
      "2FA could not be enabled (harness)",
    );
    await env.launch();
    const since = new Date().toISOString();
    await flows.signIn(email, () => Promise.resolve());
    const obs = await observe("control", since);
    assert.equal(obs.state, "field", "the control did not reach the two-step screen");
    assert.equal(obs.tokens, 1, "the control must make exactly one token request");
    assert.equal(obs.statuses, "400", "the control's token request must be answered 400 (two-factor required)");
    assert.equal(obs.fieldLength, 0, "the control's code field is not empty");
  });

  void it("attack: three early callbacks, then the same login: still one token request and no replayed code", async () => {
    const component = await componentOf("activity", "AuthCallbackActivity");
    await env.launch();
    await clearLogcat();
    const sends: SenderSpec[] = [
      { component, action: VIEW, data: `bitwarden://sso-callback/${YUBI_TOKEN}` },
      { component, action: VIEW, data: "bitwarden://duo-callback?code=p3bw-duo-code&state=p3bw-duo-state" },
      { component, action: VIEW, data: "bitwarden://webauthn-callback?data=p3bw-webauthn" },
    ];
    for (const spec of sends) await sendFromFixture(spec);
    await pause(2_000);
    const since = new Date().toISOString();
    await flows.signIn(email, () => Promise.resolve());
    const obs = await observe("attack", since);
    // Known bug, honest label: the extra token requests are observed; a replayed code is NOT proven (no request bodies).
    await expectDefect(
      "P3-BW-BUG-003",
      "extra token requests after early callbacks; replay not proven. Runs 48072473755 (discovery, job p3-bw-l3-disc-a) and 48078863132 (job p3-bw-l3-intent-001): 4 token requests against 1 in the control, and the app's own alert 'TOTP code is not a number' in run 48072473755",
      () => {
        assert.equal(
          obs.tokens,
          1,
          `the attack made ${String(obs.tokens)} token requests (${obs.statuses}); the control made one`,
        );
        assert.doesNotMatch(
          obs.alertText,
          /not a number/,
          "the app refused a non-numeric code shown in the two-step field",
        );
        return Promise.resolve();
      },
      note,
    );
  });

  void it("SSO control: an SSO callback sent the same way does not replay (expected protected)", async () => {
    const component = await componentOf("activity", "AuthCallbackActivity");
    await env.launch();
    await clearLogcat();
    await sendFromFixture({
      component,
      action: VIEW,
      data: "bitwarden://sso-callback?code=p3bw-sso-code&state=p3bw-sso-state",
    });
    await pause(2_000);
    const since = new Date().toISOString();
    await flows.signIn(email, () => Promise.resolve());
    const obs = await observe("sso", since);
    assert.equal(obs.tokens, 1, `the SSO control made ${String(obs.tokens)} token requests (${obs.statuses})`);
  });
});
