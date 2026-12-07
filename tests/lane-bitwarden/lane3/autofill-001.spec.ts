import { strict as assert } from "node:assert";
import { sentinel } from "../../../src/mobile/bitwarden/sentinel.js";
import { makeEnv, sweepSeeded } from "../support.js";
import {
  bindBitwardenAutofill,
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
 * P3-BW-AUTOFILL-001: a package whose name only resembles a web domain gets the login offered (lane 3, promoted from
 * discovery job b). Plausible finding. Oracle, as in the case list: the picker of the lookalike package com.p3victim.phish
 * must not list a login whose only URI is https://p3victim.com, because no vault item names that package.
 * Controls: the androidapp://com.p3victim.phish item is offered to its own package (the oracle sees a match), and
 * org.other.phish gets nothing for the same vault.
 *
 * Each test uses a vault that holds only the item under test (see autofill-common.ts for why). The case is a plain assertion
 * for now: a red here is one observation, and the known-bug marker is added only after a second red run (maintainer decision).
 */

const caseId = "P3-BW-AUTOFILL-001";
const env = makeEnv();
const { flows, seed, client, run } = env;
const dir = runDir("autofill-001");
const note = noter(dir);
const claimed = sentinel(env.runId, "af001", "claimed");
const control = sentinel(env.runId, "af001", "control");
const pw = sentinel(env.runId, "af001", "pw");
const user = sentinel(env.runId, "af001", "user");
const scrub = [pw, user];
const PACKAGES = [VICTIM, OTHER];

async function vaultWith(items: ReadonlyArray<{ name: string; uri: string }>): Promise<void> {
  await sweepSeeded(env, caseId);
  const session = await env.session(seed.email, seed.masterPassword);
  for (const item of items) {
    await client.createLogin(session, item.name, user, pw, { uri: item.uri });
  }
}

async function signInFresh(): Promise<void> {
  await flows.signIn(seed.email, env.launch);
  await flows.waitVaultList();
}

void describe(`${caseId} a look-alike package gets a web-domain login (plausible finding)`, () => {
  before(async () => {
    await installFixtures([VICTIM, OTHER]);
    await bindBitwardenAutofill();
    note("autofill service bound from the manifest's AutofillService class (the class name is not printed)");
  });

  after(async () => {
    // Always runs. Restores the service and removes the fixture packages, then sweeps this case's items.
    for (const line of await restoreAutofill(PACKAGES)) note(line);
    await sweepSeeded(env, caseId);
  });

  void it("lookalike: the p3victim.com login is not offered to com.p3victim.phish when no item names that package", async () => {
    await vaultWith([{ name: claimed, uri: "https://p3victim.com" }]);
    await signInFresh();
    const picker = await focusPicker(`${VICTIM}/com.p3fixture.LoginFormActivity`);
    savePicker(dir, "lookalike", picker, scrub);
    const shown = namesShown(picker.source, [claimed]);
    note(`lookalike: datasets ${String(picker.datasets)}, claimed name shown ${String(shown.length > 0)}`);
    assert.deepEqual(
      shown,
      [],
      "PRODUCT BUG candidate: the p3victim.com login is offered to com.p3victim.phish, a package no vault item names",
    );
  });

  void it("control: the androidapp:// item of com.p3victim.phish is offered to its own package", async () => {
    await vaultWith([{ name: control, uri: "androidapp://com.p3victim.phish" }]);
    await signInFresh();
    const picker = await focusPicker(`${VICTIM}/com.p3fixture.LoginFormActivity`);
    savePicker(dir, "control-own-package", picker, scrub);
    assert.deepEqual(namesShown(picker.source, [control]), [control], "the control item is not offered (oracle blind)");
  });

  void it("control: org.other.phish gets nothing for the same web-domain login", async () => {
    await vaultWith([{ name: claimed, uri: "https://p3victim.com" }]);
    await signInFresh();
    const picker = await focusPicker(`${OTHER}/com.p3fixture.LoginFormActivity`);
    savePicker(dir, "other-package", picker, scrub);
    assert.deepEqual(namesShown(picker.source, [claimed, control]), [], "org.other.phish was offered a login");
    run.log(`other package: datasets ${String(picker.datasets)} (recorded)`);
  });
});
