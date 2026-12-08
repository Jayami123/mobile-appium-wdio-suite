import { FIXTURE_PACKAGES } from "../../../../src/fixtures/fixture-app.js";
import { installFixtures } from "../autofill-common.js";
import { browser } from "@wdio/globals";
import { findRoute } from "../../../../src/mobile/bitwarden/server-window.js";
import { base32Decode, totp, waitForFreshStepMs } from "../../../../src/mobile/bitwarden/totp.js";
import { BW } from "../../../../src/mobile/bitwarden/screens.js";
import type { SenderSpec } from "../../../../src/fixtures/intent-sender.js";
import type { VwSession } from "../../../../src/mobile/bitwarden/vw-api.js";
import { logSince, makeEnv, pollUntil } from "../../support.js";
import {
  assertSenderEvidence,
  senderEvidence,
  clearLogcat,
  componentOf,
  noter,
  pause,
  runDir,
  saveDump,
  senderReport,
  sendFromFixture,
} from "../support.js";

/**
 * TEMPORARY DISCOVERY, job p3-bw-l3-disc-a (suite bw-l3-disc-a). Record only, never counted.
 * Groundwork for P3-BW-INTENT-001 (docs/plans/2026-12-07-p3-bw-lane3.md, D1): a TOTP user, the two-step screen with nothing
 * sent first (control), then the same login after three early callbacks through the fixture sender. Token requests are
 * counted in the Vaultwarden log window of each run. No code is typed and no code is printed.
 *
 * Callback shapes, from the pinned source:
 *   YubiKey: AuthCallbackViewModel.kt 28 to 36 (yubiKey branch first), YubiKeyResultUtils.kt 18 to 29 (the data string must end
 *     in 32 to 64 modhex characters, 44 kept). The probe uses bitwarden://sso-callback/<token> because the manifest sets
 *     intentMatchingFlags enforceIntentFilter (AndroidManifest.xml, application): an explicit intent with no matching filter
 *     is expected to be dropped by the framework. Both the filter behaviour and the replay are UNVERIFIED until this runs.
 *   Duo: DuoUtils.kt 73 to 81 (code and state query parameters). WebAuthn: WebAuthUtils.kt 32 to 45 and 76 to 78 (data or error).
 */

const caseId = "P3-BW-INTENT-001";
const env = makeEnv();
const { run, seed, flows, client } = env;
const dir = runDir("d1-intent-001");
const note = noter(dir);
const email = `p3bw-${env.runId}-disc1-c@p3.test`;
/** 44 modhex characters, the YubiKey OTP length the source keeps (YubiKeyResultUtils.kt 8 and 24). Not a real OTP. */
const YUBI_TOKEN = "cbdefghijklnrtuv".repeat(3).slice(0, 44);
const VIEW = "android.intent.action.VIEW";

const pause8 = (): Promise<void> => pause(8_000);

/** A document wait is never a screen wait: the next TOTP step (RFC 6238 section 4.2), as in the lane 1 SESS-002 spec. */
async function freshCode(key: string): Promise<string> {
  const wait = waitForFreshStepMs(Date.now());
  if (wait > 0) await pause(wait);
  return totp(base32Decode(key), Date.now());
}

void describe(`${caseId} discovery d1: early callbacks and the TOTP two-step screen (record only)`, () => {
  let userC: VwSession | undefined;

  before(async () => {
    // The sender must be installed before the callbacks are sent (round 6: this spec never installed it, so every
    // START was class-not-found). The evidence is written before the assertion.
    await installFixtures([FIXTURE_PACKAGES.sender]);
    assertSenderEvidence(await senderEvidence(dir));
  });

  after(async () => {
    if (userC === undefined) return;
    // A failed cleanup throws, so the probe fails instead of leaving the disposable account behind.
    await client.deleteAccount(userC, seed.masterPassword);
    note("cleanup: the TOTP user was deleted");
  });

  /** Two-step screen: the page source (scrubbed), the token requests in the window, and the code field's emptiness. */
  async function record(label: string, since: string): Promise<void> {
    saveDump(dir, `${label}-two-step.xml`, await flows.pageSource(), [seed.masterPassword]);
    const window = await logSince(since);
    const tokens = findRoute(window, { method: "POST", path: /^\/identity\/connect\/token$/ });
    note(
      `${label}: token requests ${String(tokens.length)}, statuses ${tokens.map((t) => String(t.status)).join(",") || "none"}`,
    );
    const field = await browser.$(BW.twoStepCode).getText();
    note(
      `${label}: 2FA code field ${field.length === 0 ? "empty" : `non-empty (length ${String(field.length)}, value not recorded)`}`,
    );
    const alert = await flows.alertText();
    note(`${label}: alert ${alert ?? "none"}`);
  }

  void it("control: the TOTP user's two-step screen with nothing sent first", async () => {
    await client.register(email, seed.masterPassword);
    userC = await env.session(email, seed.masterPassword);
    const { key, verificationToken } = await client.authenticatorKey(userC, seed.masterPassword);
    const status = await client.enableAuthenticator(userC, key, await freshCode(key), verificationToken);
    note(`2FA enable status ${String(status)}`);
    if (status !== 200) throw new Error("2FA could not be enabled (harness)");
    // A fresh process: nothing is queued in the app's channels yet (env.launch clears the data too).
    await env.launch();
    const since = new Date().toISOString();
    await flows.signIn(email, () => Promise.resolve());
    await pollUntil(
      "the two-step screen",
      async () => ((await browser.$(BW.twoStepCode).isDisplayed()) ? true : undefined),
      60_000,
    );
    await pause8();
    await record("control", since);
  });

  void it("attack: three early callbacks through the fixture sender, then the same TOTP login", async () => {
    const component = await componentOf("activity", "AuthCallbackActivity");
    // The app process is started fresh, then the callbacks arrive before any login, so the results wait in the channels.
    await env.launch();
    const since = new Date().toISOString();
    const sends: Array<{ label: string; spec: SenderSpec }> = [
      { label: "yubikey", spec: { component, action: VIEW, data: `bitwarden://sso-callback/${YUBI_TOKEN}` } },
      {
        label: "duo",
        spec: { component, action: VIEW, data: "bitwarden://duo-callback?code=p3bw-duo-code&state=p3bw-duo-state" },
      },
      {
        label: "webauthn",
        spec: { component, action: VIEW, data: "bitwarden://webauthn-callback?data=p3bw-webauthn" },
      },
    ];
    for (const { label, spec } of sends) {
      await clearLogcat();
      await sendFromFixture(spec);
      await pause(2_000);
      const report = await senderReport();
      note(`attack ${label}: sender uid ${String(report.uid ?? "none")}, outcome ${report.outcome ?? "none"}`);
    }
    await flows.signIn(email, () => Promise.resolve());
    await pollUntil(
      "the two-step screen (attack)",
      async () => ((await browser.$(BW.twoStepCode).isDisplayed()) ? true : undefined),
      60_000,
    );
    await pause8();
    await record("attack", since);
    note(`attack: foreground package ${await browser.getCurrentPackage()}`);
    run.log("d1 finished; the replay verdict is read from the notes and the token counts, not asserted here");
  });
});
