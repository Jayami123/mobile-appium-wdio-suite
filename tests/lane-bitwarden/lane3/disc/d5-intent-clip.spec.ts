import { readFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import {
  FIXTURE_PACKAGES,
  fixtureApkPath,
  installFixtureApk,
  parseFixtureManifest,
} from "../../../../src/fixtures/fixture-app.js";
import type { SenderSpec } from "../../../../src/fixtures/intent-sender.js";
import { textContains } from "../../../../src/mobile/bitwarden/flows.js";
import { findRoute } from "../../../../src/mobile/bitwarden/server-window.js";
import { BW } from "../../../../src/mobile/bitwarden/screens.js";
import { sentinel } from "../../../../src/mobile/bitwarden/sentinel.js";
import { parseClipLog, clipVerdict, type ClipVerdict } from "../../../../src/oracles/clip.js";
import { adb, shell } from "../../../../src/oracles/adb.js";
import { logSince, makeEnv, sweepSeeded } from "../../support.js";
import { clearLogcat, componentOf, noter, pause, runDir, saveDump, senderReport, sendFromFixture } from "../support.js";

/**
 * TEMPORARY DISCOVERY, job p3-bw-l3-disc-d (suite bw-l3-disc-d). Record only, never counted.
 * Groundwork for P3-BW-INTENT-002 (plan D7) and P3-BW-LEAK-002 (plan D8).
 *
 * INTENT-002: the fixture sender fires three intents at MainActivity (exported, filters from the manifest), locked and then
 * unlocked: a passwordless request key (notificationData), a save-item key (autofill-save-item-data) and a selection key
 * (autofill-bundle-key, sent as a string, with startActivityForResult). MainViewModel reads each one with
 * getSafeParcelableExtra (IntentExtensions.kt 17 to 19), so a String cannot reach the branch. This round therefore proves
 * only that a plain string under the same keys has no effect. A parcel with the app's own class is round 2.
 * The sender runs as its own uid and the adb shell never starts the target, so the target sees a third-party caller.
 *
 * LEAK-002: copy the password with the clear-after set to 10 s (lane 2 selectors: Other, the clipboard chooser, the 10 s
 * row, Copy password), read the clip flag from the fixture's ClipReaderActivity (it can read the primary clip only while it
 * has focus, so it is brought to the front after each copy), then, in a second copy, force-stop the app inside the 10 s. The
 * other copy controls (username, TOTP, hidden field, note) have no proven selector: they are reported as not run.
 */

const caseId = "P3-BW-INTENT-002";
const env = makeEnv();
const { client, flows, seed, run, app } = env;
const dir = runDir("d5-intent-leak");
const note = noter(dir);
const FIXTURE_DIR = join(process.cwd(), ".cache", "fixture-apks");
const itemName = sentinel(env.runId, "leak002", "name");
const pw = sentinel(env.runId, "leak002", "pw");

/** Reads the P3FIX clip lines, in order, through the fixture's reader. Values are never logged, only the verdict words. */
async function clipVerdictNow(): Promise<ClipVerdict> {
  const lines = parseClipLog((await adb(["logcat", "-d", "-s", "P3FIX:V"])).toString("utf8"));
  return clipVerdict(lines);
}

/** Brings the fixture's clipboard reader to the front, so it gets focus and reads the primary clip. */
async function readClipFromFixture(): Promise<ClipVerdict> {
  await clearLogcat();
  await shell(`am start -n ${FIXTURE_PACKAGES.sender}/com.p3fixture.ClipReaderActivity`);
  await pause(2_000);
  return clipVerdictNow();
}

const SHAPES: ReadonlyArray<{ label: string; extras: NonNullable<SenderSpec["extras"]>; forResult?: boolean }> = [
  { label: "passwordless", extras: [{ key: "notificationData", value: "p3bw-probe-user" }] },
  { label: "save-item", extras: [{ key: "autofill-save-item-data", value: "p3bw-save-probe" }] },
  { label: "selection", extras: [{ key: "autofill-bundle-key", value: "p3bw-bundle-probe" }], forResult: true },
];

void describe(`${caseId} discovery d5: look-alike extras and the clipboard flag (record only)`, () => {
  after(async () => {
    await sweepSeeded(env, caseId);
  });

  void it("installs the fixture sender, records the shell identity, and the sender's uid", async () => {
    const apks = parseFixtureManifest(readFileSync(join(FIXTURE_DIR, "manifest.json"), "utf8"));
    const entry = apks.find((e) => e.packageName === FIXTURE_PACKAGES.sender);
    if (entry === undefined) throw new Error("fixture manifest has no sender (harness)");
    await installFixtureApk(fixtureApkPath(FIXTURE_DIR, entry));
    note(`installed the sender from its manifest entry, ${String(entry.size)} bytes`);
    note(`adb shell identity for the record: ${(await shell("id")).trim()}`);
  });

  void it("INTENT-002: the three look-alike shapes to MainActivity, locked and then unlocked", async () => {
    const main = await componentOf("activity", "MainActivity");
    await flows.signIn(seed.email, env.launch);
    await flows.waitVaultList();
    await flows.lockFromOverflow();
    await flows.waitUnlockScreen();

    for (const state of ["locked", "unlocked"] as const) {
      if (state === "unlocked") {
        await flows.type("unlock password", BW.masterPassword, seed.masterPassword, true);
        await flows.tap("unlock", BW.unlockButton);
        await flows.waitVaultList();
      }
      for (const shape of SHAPES) {
        await clearLogcat();
        const since = new Date().toISOString();
        await sendFromFixture({
          component: main,
          action: "android.intent.action.MAIN",
          extras: shape.extras,
          ...(shape.forResult === true ? { forResult: true } : {}),
        });
        await pause(6_000);
        const report = await senderReport();
        const window = await logSince(since);
        const counts = {
          ciphersPost: findRoute(window, { method: "POST", path: /^\/api\/ciphers$/ }).length,
          authRequestGet: findRoute(window, { method: "GET", path: /^\/api\/auth-requests\// }).length,
          tokenPost: findRoute(window, { method: "POST", path: /^\/identity\/connect\/token$/ }).length,
        };
        note(
          `${state} ${shape.label}: sender outcome ${report.outcome ?? "none"}, result ${JSON.stringify(report.result ?? "none")}, POST ciphers ${String(counts.ciphersPost)}, GET auth-requests ${String(counts.authRequestGet)}, token ${String(counts.tokenPost)}, foreground ${await browser.getCurrentPackage()}`,
        );
        saveDump(dir, `${state}-${shape.label}-source.xml`, await flows.pageSource(), [pw, seed.masterPassword]);
      }
    }
  });

  void it("LEAK-002: clear-after 10 s, copy the password, read the clip flag, then after 12 s", async () => {
    const session = await env.session(seed.email, seed.masterPassword);
    await client.createLogin(session, itemName, "u", pw);
    await flows.waitVaultList();
    await flows.openOtherSettings();
    await flows.tap("clear clipboard chooser", BW.clearClipboardChooser);
    await flows.tap("ten seconds", BW.clipboardTenSeconds);
    await flows.leaveToTabs();
    await flows.waitItemListed(itemName);
    await flows.tap("open item", textContains(itemName));
    await flows.waitItemView();
    await flows.tap("copy password", BW.copyPassword);
    await pause(1_500);
    const afterCopy = await readClipFromFixture();
    note(`clip after Copy password: ${JSON.stringify(afterCopy)}`);

    await pause(12_000);
    const afterTen = await readClipFromFixture();
    note(`clip 12 s after the copy: ${JSON.stringify(afterTen)}`);

    // Second copy, then force-stop inside the 10 s window (the adb shell force-stop, as the process-death helper does).
    await shell(`am start -n ${app.appPackage}/${app.appActivity}`);
    await pause(2_000);
    await flows.waitVaultList();
    await flows.waitItemListed(itemName);
    await flows.tap("open item", textContains(itemName));
    await flows.waitItemView();
    await flows.tap("copy password", BW.copyPassword);
    await pause(500);
    await shell(`am force-stop ${app.appPackage}`);
    await pause(12_000);
    const afterKill = await readClipFromFixture();
    note(`clip 12 s after a force-stop inside the window: ${JSON.stringify(afterKill)}`);
    note("LEAK-002 copy controls for username, TOTP, hidden field and note: not run (no proven selector in a dump)");
    saveDump(dir, "leak-002-end.txt", `${JSON.stringify({ afterCopy, afterTen, afterKill })}\n`, [pw]);
    run.log("LEAK-002 discovery finished; verdicts are read from the notes, not asserted");
  });
});
