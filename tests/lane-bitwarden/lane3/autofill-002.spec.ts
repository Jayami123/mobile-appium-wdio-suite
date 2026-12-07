import { strict as assert } from "node:assert";
import { sentinel } from "../../../src/mobile/bitwarden/sentinel.js";
import { makeEnv, sweepSeeded } from "../support.js";
import {
  bindBitwardenAutofill,
  datasetsIn,
  focusPicker,
  installFixtures,
  namesShown,
  OTHER,
  restoreAutofill,
  savePicker,
  VICTIM,
} from "./autofill-common.js";
import { noter, runDir } from "./support.js";

/**
 * P3-BW-AUTOFILL-002: an app claims any web domain in its autofill structure (lane 3, promoted from discovery job b).
 * Unknown before the run. Oracle, as in the case list: org.other.phish is not a browser. Its form claims the web domain
 * p3victim.com (ViewStructure.setWebDomain with the https scheme, DomainClaimActivity.java). The vault holds only the login
 * with https://p3victim.com. Expected: no login is offered. A hit is a product bug candidate. If the framework dropped the
 * domain before the service, the case is PROTECTED BY OS, and the record carries the dumpsys line that shows it.
 * The control is the same package and form without the claim, which must get nothing (proved in autofill-001 as well).
 *
 * Plain assertions for now: one red observation is not a known-bug marker (maintainer decision, see autofill-001).
 */

const caseId = "P3-BW-AUTOFILL-002";
const env = makeEnv();
const { flows, seed, client, run } = env;
const dir = runDir("autofill-002");
const note = noter(dir);
const claimed = sentinel(env.runId, "af002", "claimed");
const pw = sentinel(env.runId, "af002", "pw");
const user = sentinel(env.runId, "af002", "user");
const scrub = [pw, user];
const PACKAGES = [VICTIM, OTHER];

void describe(`${caseId} an app that is not a browser claims a web domain (plausible finding)`, () => {
  before(async () => {
    await installFixtures([VICTIM, OTHER]);
    await bindBitwardenAutofill();
  });

  after(async () => {
    // Always runs: restores the service, removes the fixture packages, and sweeps this case's items.
    for (const line of await restoreAutofill(PACKAGES)) note(line);
    await sweepSeeded(env, caseId);
  });

  void it("the form of org.other.phish that claims p3victim.com is offered no login", async () => {
    await sweepSeeded(env, caseId);
    const session = await env.session(seed.email, seed.masterPassword);
    await client.createLogin(session, claimed, user, pw, { uri: "https://p3victim.com" });
    await flows.signIn(seed.email, env.launch);
    await flows.waitVaultList();

    const picker = await focusPicker(`${OTHER}/com.p3fixture.DomainClaimActivity --es p3.domain p3victim.com`);
    savePicker(dir, "claim", picker, scrub);
    const shown = namesShown(picker.source, [claimed]);
    const claimLogged = picker.dumpsys.includes("p3victim.com");
    note(`claim: datasets ${String(picker.datasets)}, claimed name shown ${String(shown.length > 0)}`);
    note(
      `claim: dumpsys holds the claimed domain text ${String(claimLogged)} (PROTECTED BY OS would show the domain dropped)`,
    );
    run.log(`claim: datasets ${String(datasetsIn(picker.dumpsys))}`);
    assert.deepEqual(
      shown,
      [],
      "PRODUCT BUG candidate: a non-browser app (org.other.phish) was offered the p3victim.com login through its claimed web domain",
    );
  });

  void it("control: the same package without the claim gets no login for the same vault", async () => {
    await sweepSeeded(env, caseId);
    const session = await env.session(seed.email, seed.masterPassword);
    await client.createLogin(session, claimed, user, pw, { uri: "https://p3victim.com" });
    await flows.signIn(seed.email, env.launch);
    await flows.waitVaultList();

    const picker = await focusPicker(`${OTHER}/com.p3fixture.LoginFormActivity`);
    savePicker(dir, "control-no-claim", picker, scrub);
    assert.deepEqual(namesShown(picker.source, [claimed]), [], "the control package was offered a login");
  });
});
