import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { audit, interactiveNodes, parseDensity } from "../../../src/mobile/bitwarden/a11y.js";
import { hostReachable, pollClipboard, setAirplane } from "../../../src/mobile/bitwarden/device-net.js";
import { textContains } from "../../../src/mobile/bitwarden/flows.js";
import { openRecents, pressHome } from "../../../src/mobile/bitwarden/process.js";
import { BW } from "../../../src/mobile/bitwarden/screens.js";
import { describeSummary, summarizePng } from "../../../src/mobile/bitwarden/screen-capture.js";
import { sentinel } from "../../../src/mobile/bitwarden/sentinel.js";
import { appWindows } from "../../../src/mobile/bitwarden/window-flags.js";
import { adb, shell } from "../../../src/oracles/adb.js";
import { makeEnv } from "../support.js";
import { makeProbe } from "./probe.js";

/**
 * TEMPORARY lane 2 discovery, job B (screen, clipboard, accessibility, offline). Never asserts. Values are fake sentinels or
 * counts; the seeded master password is typed with the secret path only.
 */
const env = makeEnv();
const { run, seed, flows, app } = env;
const probe = makeProbe(env);
const outDir = join(process.cwd(), "artifacts", "bitwarden", "run");
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const byId = (id: string): string => `android=new UiSelector().resourceId("${id}")`;

async function windowFlags(label: string): Promise<string> {
  const text = (await adb(["shell", "dumpsys", "window", "windows"], 30_000)).toString("utf8");
  const windows = appWindows(text, app.appPackage);
  return `${label}: ${windows.map((w) => `${w.window.split("/").pop() ?? ""} secure=${String(w.secure)} fl=[${w.flagsLine}]`).join(" ; ") || "no app window"}`;
}

async function a11y(label: string, density: number): Promise<string> {
  const source = await browser.getPageSource();
  const nodes = interactiveNodes(source, density);
  const violations = audit(nodes);
  return `${label}: ${String(nodes.length)} interactive nodes, ${String(violations.length)} violation(s): ${violations.map((v) => `${v.id || v.className}(${v.problem})`).join("; ") || "none"}`;
}

void describe("Bitwarden lane 2 discovery B (temporary)", () => {
  void it("walks the screen, clipboard, accessibility and offline flows", async () => {
    let density = 160;
    await probe("density", async () => {
      const out = await shell("wm density");
      density = parseDensity(out);
      return `${out.replace(/\s+/g, " ").trim()} -> ${String(density)}`;
    });

    // Landing screen for the a11y audit, before login.
    await probe("landing-a11y", async () => {
      await env.launch();
      await flows.tap("welcome", BW.welcomeLogin, 60_000);
      return a11y("landing", density);
    });

    const name = sentinel(env.runId, "disc2b", "name");
    const pw = sentinel(env.runId, "disc2b", "pw");
    await flows.signIn(seed.email, env.launch);
    await probe("vault", () => flows.waitVaultList());
    await probe("window-vault-list", () => windowFlags("vault list"));
    await probe("create-item", async () => {
      await flows.createLogin(name, sentinel(env.runId, "disc2b", "user"), pw);
      await flows.waitItemListed(name);
    });
    await probe("vault-list-a11y", () => a11y("logins list", density));
    await probe("item-open", () => flows.tap("open item", textContains(name)));
    await probe("item-view-a11y", () => a11y("item view", density));
    await probe("item-show-password", () => flows.tap("show password", byId("LoginViewPasswordButton")));
    await probe("window-item-revealed", () => windowFlags("item view, password revealed"));
    await probe("item-view-close", () => flows.tap("close", BW.closeButton));
    await probe("generator-tab", () => flows.tap("generator", byId("GeneratorTab")));
    await probe("window-generator", () => windowFlags("generator"));

    // Allow screen capture on, then off.
    await probe("other-settings", async () => {
      await flows.tap("settings", BW.settingsTab);
      await flows.tap("other", BW.otherSettings);
    });
    await probe("capture-on-tap", () => flows.tap("allow screen capture", byId("AllowScreenCaptureSwitch")));
    await probe("capture-on-dialog", async () => `alert: ${(await flows.alertText()) ?? "none"}`);
    await probe("capture-on-confirm", () => flows.tap("confirm", BW.alertOkay));
    await probe("window-capture-on", () => windowFlags("allow screen capture ON"));
    await probe("capture-off-tap", () => flows.tap("allow screen capture", byId("AllowScreenCaptureSwitch")));
    await probe("capture-off-alert", async () => {
      const text = (await flows.alertText()) ?? "none";
      if (text !== "none") await flows.tap("confirm", BW.alertOkay);
      return `alert: ${text}`;
    });
    await probe("window-capture-off", () => windowFlags("allow screen capture OFF again"));

    // Recents.
    await probe("recents", async () => {
      await pressHome();
      await pause(1_500); // the launcher settles before recents opens
      await openRecents();
      await pause(2_000); // the recents animation ends before the screencap
      const png = await adb(["exec-out", "screencap", "-p"], 30_000);
      writeFileSync(join(outDir, "recents-screencap.png"), png);
      return `recents screencap ${describeSummary(summarizePng(png))}, foreground=${await browser.getCurrentPackage()}`;
    });
    await probe("recents-back", async () => {
      await shell(`am start -W -n ${app.appPackage}/${app.appActivity}`);
      await pause(1_500); // the activity returns before the next step
    });

    // Clipboard: Clear clipboard = 10 seconds, copy the item password.
    await probe("clipboard-setting", async () => {
      await flows.tap("settings", BW.settingsTab);
      await flows.tap("other", BW.otherSettings);
      await flows.tap("clear clipboard chooser", byId("ClearClipboardChooser"));
      return `chooser alert: ${(await flows.alertText()) ?? "none, a list dialog"}`;
    });
    await probe("clipboard-choose-10s", () =>
      flows.tap(
        "10 seconds",
        '//android.view.View[@resource-id="AlertRadioButtonOption"][.//android.widget.TextView[@text="10 seconds"]]',
      ),
    );
    await probe("clipboard-copy", async () => {
      await flows.tap("vault tab", BW.vaultTab);
      await flows.waitItemListed(name);
      await flows.tap("open item", textContains(name));
      await flows.tap("copy password", byId("LoginCopyPasswordButton"));
    });
    await probe("clipboard-read", async () => {
      const read = async (): Promise<string | undefined> => {
        try {
          const b64 = (await browser.execute("mobile: getClipboard", {})) as unknown as string;
          return Buffer.from(b64, "base64").toString("utf8");
        } catch {
          return undefined;
        }
      };
      const first = await read();
      const dump = (await shell("dumpsys clipboard")).slice(0, 4_000);
      writeFileSync(join(outDir, "dumpsys-clipboard.txt"), dump, "utf8");
      const cleared = await pollClipboard({ read }, (v) => v === "" || v === undefined, 45_000);
      return `getClipboard first read: ${first === undefined ? "unreadable" : first === pw ? "equals the sentinel" : `other text (${String(first.length)} chars)`}; empty after ${cleared === undefined ? "NOT within 45 s" : `${String(cleared)} ms`}`;
    });

    // Offline.
    await probe("offline-on", async () => {
      const how = await setAirplane(true);
      await pause(3_000); // the radios go down before the reachability check
      return `${how}; host reachable: ${String(await hostReachable())}`;
    });
    await probe("offline-relaunch", async () => {
      await shell(`am force-stop ${app.appPackage}`);
      await shell(`am start -W -n ${app.appPackage}/${app.appActivity}`);
      await flows.waitUnlockScreen(60_000);
    });
    await probe("offline-unlock", async () => {
      await flows.typeUnlock(seed.masterPassword);
      await flows.waitVaultList(60_000);
      await flows.waitItemListed(name);
    });
    await probe("offline-edit", async () => {
      await flows.tap("open item", textContains(name));
      await flows.tap("edit", BW.itemEdit);
      await flows.type("item name", BW.itemName, "-offline", false);
      await flows.tap("save", BW.itemSave);
      await pause(4_000); // the app answers before the screen is read
      return `after offline save: alert=${(await flows.alertText()) ?? "none"} texts=${await flows.screenTexts()}`;
    });
    await probe("offline-off", async () => {
      const how = await setAirplane(false);
      await pause(5_000); // the radios come back before the reachability check
      return `${how}; host reachable: ${String(await hostReachable())}`;
    });
    await probe("sync-after-reconnect", async () => {
      await flows.syncNowFromSettings();
      await pause(4_000); // the sync answers before the screen is read
      return flows.screenTexts();
    });
    run.log("discovery B finished");
  });
});
