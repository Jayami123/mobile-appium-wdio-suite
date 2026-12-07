import { readFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import {
  FIXTURE_PACKAGES,
  fixtureApkPath,
  installFixtureApk,
  parseFixtureManifest,
} from "../../../../src/fixtures/fixture-app.js";
import {
  resetAutofillService,
  setAutofillService,
  getAutofillSetting,
  dumpAutofill,
} from "../../../../src/oracles/autofill.js";
import { adb, shell } from "../../../../src/oracles/adb.js";
import { sentinel } from "../../../../src/mobile/bitwarden/sentinel.js";
import { readAppIdentity } from "../../../../src/mobile/pins.js";
import { makeEnv, sweepSeeded } from "../../support.js";
import { componentOf, noter, pause, runDir, saveDump } from "../support.js";

/**
 * TEMPORARY DISCOVERY, job p3-bw-l3-disc-b (suite bw-l3-disc-b). Record only, never counted.
 * Groundwork for P3-BW-AUTOFILL-001 and -002 (plan D3, D4): the Bitwarden autofill service is enabled from its manifest
 * component (settings put, the class name read from the pinned APK's own manifest), the fixture phish apps are installed
 * from their manifest entries, and the password field of each fixture form is focused. The page source and `dumpsys autofill`
 * are recorded for each focus. The vault holds two sentinel logins: one with the web URI https://p3victim.com (the lookalike
 * claim) and one with androidapp://com.p3victim.phish (the positive control for the package match).
 *
 * The autofill picker is a system window. Whether UiAutomator's page source contains it is one of the things this run
 * settles: the record says whether either sentinel item name is in the source, and never prints a secret.
 */

const caseId = "P3-BW-AUTOFILL-001";
const env = makeEnv();
const { flows, seed, client, run } = env;
const dir = runDir("d3-autofill");
const note = noter(dir);
const FIXTURE_DIR = join(process.cwd(), ".cache", "fixture-apks");
const victim = FIXTURE_PACKAGES.lookalike;
const other = FIXTURE_PACKAGES.other;
const claimed = sentinel(env.runId, "af001", "claimed");
const controlName = sentinel(env.runId, "af001", "control");
const pw = sentinel(env.runId, "af001", "pw");
const user = sentinel(env.runId, "af001", "user");

/** The fixture form's password field: the second EditText (LoginFormActivity creates username first, then password). */
const PASSWORD_FIELD = 'android=new UiSelector().className("android.widget.EditText").instance(1)';

async function focusAndRecord(label: string, launch: string, pickerNames: readonly string[]): Promise<void> {
  await shell(`am force-stop ${victim} ; am force-stop ${other}`);
  await shell(`am start -n ${launch}`);
  await pause(2_000);
  await browser.$(PASSWORD_FIELD).click();
  await pause(4_000);
  const source = await browser.getPageSource();
  saveDump(dir, `${label}-source.xml`, source, [pw]);
  const inSource = pickerNames.filter((n) => source.includes(n));
  note(`${label}: sentinel item names in the page source: ${String(inSource.length)} of ${String(pickerNames.length)}`);
  const dump = await dumpAutofill();
  note(
    `${label}: dumpsys autofill showsFillUi=${String(dump.showsFillUi)} noSessions=${String(dump.noSessions)} serviceAtZero=${String(dump.serviceAtZero)}`,
  );
  saveDump(dir, `${label}-dumpsys-autofill.txt`, (await adb(["shell", "dumpsys", "autofill"])).toString("utf8"), [pw]);
  note(`${label}: focus recorded`);
}

void describe(`${caseId} discovery d3: lookalike package and app-declared domain (record only)`, () => {
  after(async () => {
    try {
      await resetAutofillService();
      note("restore: autofill service reset to null");
    } catch {
      note("restore: autofill reset failed (labelled)");
    }
    for (const pkg of [victim, other]) {
      await adb(["uninstall", pkg]).catch(() => undefined);
    }
    await sweepSeeded(env, caseId);
  });

  void it("seeds the two sentinel logins and records the fixture APK manifest entries", async () => {
    const session = await env.session(seed.email, seed.masterPassword);
    await client.createLogin(session, claimed, user, pw, { uri: "https://p3victim.com" });
    await client.createLogin(session, controlName, user, pw, { uri: "androidapp://com.p3victim.phish" });
    const apks = parseFixtureManifest(readFileSync(join(FIXTURE_DIR, "manifest.json"), "utf8"));
    for (const pkg of [victim, other]) {
      const entry = apks.find((e) => e.packageName === pkg);
      if (entry === undefined) throw new Error(`fixture manifest has no ${pkg} (harness)`);
      await installFixtureApk(fixtureApkPath(FIXTURE_DIR, entry));
      note(`installed fixture ${pkg} from its manifest entry, ${String(entry.size)} bytes`);
    }
  });

  void it("enables Bitwarden as the autofill service from the manifest class name, then unlocks", async () => {
    const service = await componentOf("service", "AutofillService");
    const pkg = readAppIdentity(process.cwd(), "bitwarden").appPackage;
    await setAutofillService(`${pkg}/${service}`);
    const setting = await getAutofillSetting();
    note(`autofill setting: ${setting.kind === "service" ? "service set to the Bitwarden component" : "unset"}`);
    await env.launch();
    await flows.signIn(seed.email, () => Promise.resolve());
    await flows.waitVaultList();
  });

  void it("victim (lookalike package): the password field of the form with the p3victim.com login", async () => {
    await focusAndRecord("victim", `${victim}/com.p3fixture.LoginFormActivity`, [claimed, controlName]);
    run.log("victim focus done; the offer is read from the notes, not asserted in discovery");
  });

  void it("other (no claim): the same field in the other package's form", async () => {
    await focusAndRecord("other", `${other}/com.p3fixture.LoginFormActivity`, [claimed, controlName]);
  });

  void it("other with an app-declared web domain (AUTOFILL-002): DomainClaimActivity with p3.domain", async () => {
    await focusAndRecord("domain-claim", `${other}/com.p3fixture.DomainClaimActivity --es p3.domain p3victim.com`, [
      claimed,
      controlName,
    ]);
    note(`autofill service at the end: ${JSON.stringify((await dumpAutofill()).serviceAtZero)}`);
  });
});
