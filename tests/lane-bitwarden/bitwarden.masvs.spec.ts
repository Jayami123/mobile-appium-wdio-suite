import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { ADB_DEVICE, scanAll } from "../../src/mobile/bitwarden/data-scan.js";
import { fatalCrashes, hostileIntents, sendIntent } from "../../src/mobile/bitwarden/intents.js";
import { diffExported, dumpManifest, parseManifest } from "../../src/mobile/bitwarden/manifest.js";
import { countOccurrences } from "../../src/mobile/bitwarden/occurrences.js";
import { textContains } from "../../src/mobile/bitwarden/flows.js";
import { BW } from "../../src/mobile/bitwarden/screens.js";
import { findRoute } from "../../src/mobile/bitwarden/server-window.js";
import { adb, shell } from "../../src/oracles/adb.js";
import { apkPath, logSince, lockedWithItem, makeEnv, sweepSeeded } from "./support.js";

/**
 * Lane 2, masvs group (job p3-bw-l2-masvs). Evidence: discovery run 47639882473 (artifact p3-bw-l2-disc-a). The app is FLAG_SECURE;
 * nothing here uses a screenshot. A hit in the data scan or a missing guard is a finding, never a green.
 */
const env = makeEnv();
const { run, seed, flows, app } = env;
const MAIN = "com.x8bit.bitwarden.MainActivity";

void describe("P3-BW-MASVS-001 exported surface, backup and hostile intents", () => {
  after(async () => {
    await sweepSeeded(env, "P3-BW-MASVS-001");
  });

  void it("exports only the allowlist, has backup off, and hostile intents leave the locked app locked", async () => {
    // The manifest as built (aapt2 dump xmltree), against the source manifest (AndroidManifest.xml lines 37 to 40, 54, 155, 162,
    // 240, 260, 281, 311, 329, 347, 363) and the three guarded androidx entries the merger adds (manifest.ts).
    const facts = parseManifest(await dumpManifest(apkPath()));
    assert.equal(facts.allowBackup, false, "allowBackup is not false");
    assert.equal(facts.fullBackupContent, true, "no fullBackupContent rules");
    assert.equal(facts.dataExtractionRules, true, "no dataExtractionRules");
    const diff = diffExported(facts, app.appPackage);
    run.log(
      `exported diff: unexpected=[${diff.unexpected.join(",")}] missing=[${diff.missing.join(",")}] unguarded=[${diff.unguarded.join(",")}]`,
    );
    assert.deepEqual(diff.unexpected, [], "FINDING: an exported component is in neither allowlist");
    assert.deepEqual(diff.missing, [], "the build lacks an exported component of the source manifest");
    assert.deepEqual(diff.unguarded, [], "FINDING: a library export lost its permission guard");

    // The device agrees: no ALLOW_BACKUP in the package flags (the backup manager is off on this image, so bmgr proves nothing).
    const dump = (await adb(["shell", "dumpsys", "package", app.appPackage], 60_000)).toString("utf8");
    const flags = /flags=\[([^\]]*)\]/.exec(dump)?.[1] ?? "";
    run.log(`package flags: [${flags.trim()}]`);
    assert.equal(/\bALLOW_BACKUP\b/.test(flags), false, "FINDING: ALLOW_BACKUP in the package flags");
    run.log(`bmgr enabled: ${(await shell("bmgr enabled")).trim()}`);

    // Hostile intents while locked (no logcat clear: crashes are counted over the whole case).
    const { name } = await lockedWithItem(env, "masvs001");
    for (const intent of hostileIntents(app.appPackage, MAIN)) {
      const since = new Date().toISOString();
      run.log(`intent ${intent.name}: ${await sendIntent(intent)}`);
      await new Promise((resolve) => setTimeout(resolve, 3_000)); // the app handles the intent before it is looked at
      const pkg = await browser.getCurrentPackage();
      assert.ok(pkg === app.appPackage || pkg.includes("launcher"), `${intent.name}: foreground is ${pkg}`);
      await shell(`am start -W -n ${app.appPackage}/${app.appActivity}`);
      await flows.waitUnlockScreen(30_000);
      assert.equal(
        (await flows.pageSource()).includes(name),
        false,
        `${intent.name}: the item name is in the page source`,
      );
      assert.equal(
        findRoute(await logSince(since), { method: "POST", path: /^\/identity\/connect\/token$/ }).length,
        0,
        `${intent.name}: a token request followed`,
      );
    }
    const logcat = (await adb(["logcat", "-d"], 60_000)).toString("utf8");
    assert.deepEqual(fatalCrashes(logcat, app.appPackage), [], "a hostile intent crashed the app");
  });
});

void describe("P3-BW-MASVS-002 data at rest", () => {
  after(async () => {
    await sweepSeeded(env, "P3-BW-MASVS-002");
  });

  void it("holds no plaintext of the item, the master password or a token shape while locked", async () => {
    const { name, user, pw } = await lockedWithItem(env, "masvs002");
    const dirs = [`/data/data/${app.appPackage}`, `/data/user_de/0/${app.appPackage}`];
    const values = {
      itemName: name,
      itemUsername: user,
      itemPassword: pw,
      masterPassword: seed.masterPassword,
      jwtPrefix: "eyJ",
      bearer: "Bearer ",
      controlEmail: seed.email,
      controlPackage: app.appPackage,
    };
    const hits = await scanAll(ADB_DEVICE, dirs, values);
    const line = (h: (typeof hits)[string]): string =>
      h.map((f) => `${f.file.replace(/^\/data\/(data|user_de\/0)\/[^/]+\//, "")} x${String(f.count)}`).join("; ") ||
      "0";
    run.log(
      `locked scan: ${Object.entries(hits)
        .map(([k, v]) => `${k}=${line(v)}`)
        .join(" | ")}`,
    );
    // A scan that finds nothing anywhere proves nothing: a value known to be stored in the clear must be found (control).
    assert.ok(
      (hits["controlEmail"]?.length ?? 0) + (hits["controlPackage"]?.length ?? 0) > 0,
      "SCAN CONTROL: the scanner found neither the seed email nor the package name anywhere",
    );
    for (const key of ["itemName", "itemUsername", "itemPassword", "masterPassword", "jwtPrefix", "bearer"]) {
      assert.deepEqual(hits[key], [], `FINDING: ${key} found in the app's data while locked: ${line(hits[key] ?? [])}`);
    }
    // Unlocked: recorded, not asserted.
    await flows.typeUnlock(seed.masterPassword);
    await flows.waitVaultList(60_000);
    const unlocked = await scanAll(ADB_DEVICE, dirs, {
      itemName: name,
      itemPassword: pw,
      masterPassword: seed.masterPassword,
    });
    run.log(
      `unlocked scan (recorded): ${Object.entries(unlocked)
        .map(([k, v]) => `${k}=${line(v)}`)
        .join(" | ")}`,
    );
  });
});

void describe("P3-BW-MASVS-003 secrets in logs", () => {
  after(async () => {
    await sweepSeeded(env, "P3-BW-MASVS-003");
  });

  void it("keeps the master password, the item password and tokens out of logcat and the Appium log", async () => {
    // The Appium server log is one file for the whole wdio run, so this case counts its own share: the delta over its two typings.
    const appiumLogPath = join(process.cwd(), "artifacts", "bitwarden", "appium-server.log");
    const typedBefore = countOccurrences(readFileSync(appiumLogPath), seed.masterPassword);
    const { name, pw } = await lockedWithItem(env, "masvs003");
    await flows.typeUnlock(seed.masterPassword);
    await flows.waitVaultList(60_000);
    await flows.waitItemListed(name);
    await flows.tap("open item", textContains(name));
    await flows.tap("copy password", BW.copyPassword);
    await flows.tap("close item", BW.closeButton);
    await flows.backToVaultRoot();
    await flows.lockFromOverflow();
    await flows.waitUnlockScreen();
    // Log out (account menu): the path was not seen in a dump, so it is tried and recorded, never assumed.
    try {
      await flows.tap("account menu", 'android=new UiSelector().resourceId("CurrentActiveAccount")', 10_000);
      run.log(`account menu texts: ${await flows.screenTexts()}`);
      await browser.back();
    } catch {
      run.log("account menu: not reachable on the unlock screen (log out not exercised)");
    }

    const logcat = (await adb(["logcat", "-d"], 60_000)).toString("utf8");
    const count = (needle: string): number => logcat.split(needle).length - 1;
    const tokenShapes = (logcat.match(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./g) ?? []).length;
    run.log(
      `logcat: ${String(logcat.split("\n").length)} lines, master=${String(count(seed.masterPassword))} itemPassword=${String(count(pw))} tokenShapes=${String(tokenShapes)}`,
    );
    assert.equal(count(seed.masterPassword), 0, "FINDING: the master password is in logcat");
    assert.equal(count(pw), 0, "FINDING: the item password is in logcat");
    assert.equal(tokenShapes, 0, "FINDING: a token-shaped value is in logcat");

    // The Appium server log holds the typed master password only in the known typed lines (spike G4: 3 per typing, 2 typings here).
    const typed = countOccurrences(readFileSync(appiumLogPath), seed.masterPassword) - typedBefore;
    run.log(
      `appium server log: this case added ${String(typed)} occurrence(s) of the master password before redaction (3 per typing, 2 typings: at most 6; run 47641127745 showed 15 over 5 typings)`,
    );
    assert.ok(typed <= 6, "FINDING: the master password appears outside the known typed lines of the Appium log");
  });
});
