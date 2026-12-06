import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { ADB_DEVICE, scanAll } from "../../../src/mobile/bitwarden/data-scan.js";
import { fatalCrashes, hostileIntents, sendIntent } from "../../../src/mobile/bitwarden/intents.js";
import { diffExported, dumpManifest, parseManifest } from "../../../src/mobile/bitwarden/manifest.js";
import { sentinel } from "../../../src/mobile/bitwarden/sentinel.js";
import { findRoute } from "../../../src/mobile/bitwarden/server-window.js";
import { adb, shell } from "../../../src/oracles/adb.js";
import { logSince, makeEnv } from "../support.js";
import { makeProbe } from "./probe.js";

/**
 * TEMPORARY lane 2 discovery, job A (masvs): the manifest as built, backup, data at rest, hostile intents, logcat counts.
 * Never asserts; the probe wrapper records each result. Secrets are never printed: counts and file names only.
 */
const env = makeEnv();
const { seed, flows, app } = env;
const probe = makeProbe(env);
const outDir = join(process.cwd(), "artifacts", "bitwarden", "run");
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

void describe("Bitwarden lane 2 discovery A (temporary)", () => {
  void it("walks the masvs flows", async () => {
    const pins = JSON.parse(readFileSync(join(process.cwd(), "apps", "pins.json"), "utf8")) as {
      apps: Record<string, { assetName: string }>;
    };
    const apk = join(process.cwd(), ".cache", "apks", pins.apps["bitwarden"]?.assetName ?? "");

    await probe("manifest-as-built", async () => {
      const tree = await dumpManifest(apk);
      writeFileSync(join(outDir, "manifest-xmltree.txt"), tree, "utf8");
      const facts = parseManifest(tree);
      const diff = diffExported(facts, app.appPackage);
      return `allowBackup=${String(facts.allowBackup)} fullBackupContent=${String(facts.fullBackupContent)} dataExtractionRules=${String(facts.dataExtractionRules)} components=${String(facts.components.length)} exported=${String(facts.components.filter((c) => c.exported).length)} unexpected=[${diff.unexpected.join(",")}] missing=[${diff.missing.join(",")}]`;
    });
    await probe("dumpsys-package", async () => {
      const text = (await adb(["shell", "dumpsys", "package", app.appPackage], 60_000)).toString("utf8");
      writeFileSync(join(outDir, "dumpsys-package.txt"), text, "utf8");
      const flags = /flags=\[([^\]]*)\]/.exec(text)?.[1] ?? "none";
      return `flags=[${flags.trim()}] (${String(text.length)} chars)`;
    });
    await probe("bmgr", async () => {
      const parts: string[] = [];
      for (const cmd of ["bmgr enabled", "bmgr list transports", `bmgr backupnow ${app.appPackage}`]) {
        try {
          parts.push(`${cmd}: ${(await shell(cmd)).replace(/\s+/g, " ").trim().slice(0, 200)}`);
        } catch {
          parts.push(`${cmd}: failed`);
        }
      }
      return parts.join(" | ");
    });

    // The item, then lock, then the scans.
    const name = sentinel(env.runId, "disc2", "name");
    const user = sentinel(env.runId, "disc2", "user");
    const pw = sentinel(env.runId, "disc2", "pw");
    await flows.signIn(seed.email, env.launch);
    await probe("vault", () => flows.waitVaultList());
    await probe("create-item", async () => {
      await flows.createLogin(name, user, pw);
      await flows.waitItemListed(name);
    });
    await probe("lock", async () => {
      await flows.backToVaultRoot();
      await flows.lockFromOverflow();
      await flows.waitUnlockScreen();
    });
    const dirs = [`/data/data/${app.appPackage}`, `/data/user_de/0/${app.appPackage}`];
    const values = { name, user, pw, masterPassword: seed.masterPassword, jwtPrefix: "eyJ", bearer: "Bearer " };
    const report = async (label: string): Promise<string> => {
      const hits = await scanAll(ADB_DEVICE, dirs, values);
      return `${label}: ${Object.entries(hits)
        .map(
          ([k, v]) =>
            `${k}=${v.map((h) => `${h.file.replace(/^\/data\/(data|user_de\/0)\/[^/]+\//, "")}x${String(h.count)}`).join(";") || "0"}`,
        )
        .join(" ")}`;
    };
    await probe("scan-locked", () => report("locked"));
    await probe("unlock", async () => {
      await flows.typeUnlock(seed.masterPassword);
      await flows.waitVaultList(60_000);
    });
    await probe("scan-unlocked", () => report("unlocked"));

    // Hostile intents while locked.
    await probe("lock-again", async () => {
      await flows.lockFromOverflow();
      await flows.waitUnlockScreen();
    });
    for (const intent of hostileIntents(app.appPackage, "com.x8bit.bitwarden.MainActivity")) {
      const since = new Date().toISOString();
      const slug = intent.name.replace(/\s+/g, "-");
      await probe(`intent-${slug}`, async () => {
        await adb(["logcat", "-c"]);
        const out = await sendIntent(intent);
        await pause(3_000); // the app handles the intent before it is looked at
        const logcat = (await adb(["logcat", "-d"], 30_000)).toString("utf8");
        const crashes = fatalCrashes(logcat, app.appPackage).length;
        const pkg = await browser.getCurrentPackage();
        const locked = await flows.unlockScreenShown();
        const leaked = (await flows.pageSource()).includes(name);
        const tokens = findRoute(await logSince(since), {
          method: "POST",
          path: /^\/identity\/connect\/token$/,
        }).length;
        return `am: ${out} | foreground=${pkg} unlockScreen=${String(locked)} itemNameInSource=${String(leaked)} crashes=${String(crashes)} tokenRequests=${String(tokens)}`;
      });
      await probe(`recover-after-${slug}`, async () => {
        await shell(`am start -W -n ${app.appPackage}/${app.appActivity}`);
        await pause(1_500); // the activity comes to the front before the next intent
        return `unlockScreen=${String(await flows.unlockScreenShown())}`;
      });
    }

    // Logcat of the whole run, counts only.
    await probe("logcat-counts", async () => {
      const logcat = (await adb(["logcat", "-d"], 60_000)).toString("utf8");
      const count = (needle: string): number => logcat.split(needle).length - 1;
      return `master=${String(count(seed.masterPassword))} itemPassword=${String(count(pw))} itemName=${String(count(name))} bearer=${String(count("Bearer "))} jwtPrefix=${String(count("eyJ"))} lines=${String(logcat.split("\n").length)}`;
    });
  });
});
