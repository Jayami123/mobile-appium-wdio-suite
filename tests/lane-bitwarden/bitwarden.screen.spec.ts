import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { audit, interactiveNodes, parseDensity } from "../../src/mobile/bitwarden/a11y.js";
import { pollClipboard } from "../../src/mobile/bitwarden/device-net.js";
import { textContains } from "../../src/mobile/bitwarden/flows.js";
import { openRecents, pressHome, relaunch, waitBackground } from "../../src/mobile/bitwarden/process.js";
import { hasContent, isBlank, snapshotRegion, thumbnail } from "../../src/mobile/bitwarden/recents.js";
import { BW } from "../../src/mobile/bitwarden/screens.js";
import { allSecure, readAppWindows } from "../../src/mobile/bitwarden/window-flags.js";
import { adb, shell } from "../../src/oracles/adb.js";
import { lockedWithItem, makeEnv, sweepSeeded } from "./support.js";

/**
 * Lane 2, screen group (job p3-bw-l2-screen). Evidence: discovery run 47639882473 (artifact p3-bw-l2-disc-b): SECURE in the `fl=`
 * of the app window on the vault list, the item view with the password revealed and the generator; no SECURE with
 * "Allow screen capture" on; `mobile: getClipboard` reads the clipboard; `wm density` 160. Source: MainActivity.kt lines 251 to
 * 255, OtherScreen.kt lines 193, 226 to 228, BitwardenClipboardManagerImpl.kt lines 40 to 75, ClearClipboardWorker.kt.
 */
const env = makeEnv();
const { run, seed, flows, app } = env;
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function expectSecure(label: string, secure: boolean): Promise<void> {
  const windows = await readAppWindows(app.appPackage);
  run.log(
    `window ${label}: ${windows.map((w) => `${w.window.split("/").pop() ?? ""} secure=${String(w.secure)} fl=[${w.flagsLine}]`).join(" ; ") || "no app window"}`,
  );
  assert.equal(allSecure(windows), secure, `${label}: SECURE flag is ${secure ? "missing" : "set"}`);
}

/** Recents: Home, the overview, the thumbnail region from the launcher's own node, then the share of non-background pixels. */
async function recentsThumbnail(): Promise<{ nonBackground: number }> {
  await pressHome();
  await waitBackground(browser, app);
  await pause(1_500); // the launcher settles before the overview opens
  await openRecents();
  await pause(2_000); // the overview animation ends before the capture
  const source = await browser.getPageSource();
  const png = await adb(["exec-out", "screencap", "-p"], 30_000);
  const size = /Physical size: (\d+)x(\d+)/.exec(await shell("wm size"));
  const region = snapshotRegion(source, Number(size?.[1] ?? 0), Number(size?.[2] ?? 0));
  assert.ok(region !== undefined, "the overview has no thumbnail node (com.android.launcher3:id/snapshot)");
  const t = thumbnail(png, region);
  run.log(`recents thumbnail: non-background share ${t.nonBackground.toFixed(4)}`);
  return t;
}

async function setCaptureAllowed(on: boolean): Promise<void> {
  await flows.tap("settings tab", BW.settingsTab);
  await flows.tap("other settings", BW.otherSettings);
  await flows.tap("allow screen capture", BW.allowScreenCapture);
  if (on) {
    // Observed: "Allow screen capture: Are you sure you want to turn on screen capture?" (run 47639882473). Turning off asks nothing.
    assert.match((await flows.alertText()) ?? "", /Allow screen capture/, "the confirmation dialog changed");
    await flows.tap("confirm", BW.alertOkay);
  }
  await flows.tap("vault tab", BW.vaultTab);
}

void describe("P3-BW-MASVS-004 screen exposure", () => {
  after(async () => {
    await sweepSeeded(env, "P3-BW-MASVS-004");
  });

  void it("sets SECURE on every screen, drops it only when capture is allowed, and blanks the recents thumbnail", async () => {
    const { name } = await lockedWithItem(env, "masvs004");
    await expectSecure("unlock screen", true);
    await flows.typeUnlock(seed.masterPassword);
    await flows.waitVaultList(60_000);
    await expectSecure("vault list", true);
    await flows.waitItemListed(name);
    await flows.tap("open item", textContains(name));
    await flows.tap("show password", BW.showPassword);
    await expectSecure("item view, password revealed", true);
    await flows.tap("close item", BW.closeButton);
    await flows.backToVaultRoot();
    await flows.tap("generator", BW.generatorTab);
    await expectSecure("generator", true);
    await flows.tap("vault tab", BW.vaultTab);

    // (c) recents with the flag set: the thumbnail is blank.
    const blank = await recentsThumbnail();
    assert.equal(isBlank(blank), true, `the recents thumbnail shows content (share ${blank.nonBackground.toFixed(4)})`);
    await relaunch(browser, app, run.log);
    await flows.waitVaultList(30_000);

    // (b) negative control: capture allowed drops the flag, and the thumbnail shows content; both are restored in `finally`.
    let on = false;
    try {
      await setCaptureAllowed(true);
      on = true;
      await expectSecure("allow screen capture ON", false);
      const shown = await recentsThumbnail();
      assert.equal(
        hasContent(shown),
        true,
        `with capture allowed the thumbnail is still blank (share ${shown.nonBackground.toFixed(4)})`,
      );
      await relaunch(browser, app, run.log);
      await flows.waitVaultList(30_000);
    } finally {
      if (on) {
        await setCaptureAllowed(false);
        await expectSecure("allow screen capture OFF again", true);
      }
    }
  });
});

void describe("P3-BW-MASVS-005 clipboard", () => {
  after(async () => {
    await sweepSeeded(env, "P3-BW-MASVS-005");
  });

  const read = async (): Promise<string | undefined> => {
    try {
      const b64 = (await browser.execute("mobile: getClipboard", {})) as unknown as string;
      return Buffer.from(b64, "base64").toString("utf8");
    } catch {
      return undefined;
    }
  };

  async function chooseClear(row: string): Promise<void> {
    await flows.tap("settings tab", BW.settingsTab);
    await flows.tap("other settings", BW.otherSettings);
    await flows.tap("clear clipboard", BW.clearClipboardChooser);
    await flows.tap("clear choice", row);
    await flows.tap("vault tab", BW.vaultTab);
  }

  async function copyItemPassword(name: string): Promise<void> {
    await flows.waitItemListed(name);
    await flows.tap("open item", textContains(name));
    await flows.tap("copy password", BW.copyPassword);
  }

  void it("clears the copied password after the 10 second setting, and keeps it with Never (control)", async () => {
    const { name, pw } = await lockedWithItem(env, "masvs005");
    await flows.typeUnlock(seed.masterPassword);
    await flows.waitVaultList(60_000);

    await chooseClear(BW.clipboardTenSeconds);
    await copyItemPassword(name);
    assert.equal(await read(), pw, "the clipboard does not hold the copied password right after Copy");
    // The sensitive flag is not readable on this image (`dumpsys clipboard` prints nothing): recorded, not asserted.
    // Source: a WorkManager job after 10 s (BitwardenClipboardManagerImpl.kt line 72); measured 9.3 s in discovery.
    const cleared = await pollClipboard({ read }, (v) => v === "" || v === undefined, 30_000);
    run.log(`clipboard cleared after ${cleared === undefined ? "NOT within 30 s" : `${String(cleared)} ms`}`);
    assert.ok(cleared !== undefined, "the clipboard was not cleared within 30 s of a 10 second setting");

    // Control: Never keeps it for the same wait.
    await flows.tap("close item", BW.closeButton);
    await flows.backToVaultRoot();
    await chooseClear(BW.clipboardNever);
    await copyItemPassword(name);
    assert.equal(await read(), pw, "Never: the clipboard does not hold the copied password right after Copy");
    await pause(20_000); // longer than the 10 second job plus its measured delay: Never must keep the value
    assert.equal(await read(), pw, "Never: the clipboard was cleared");
  });
});

void describe("P3-BW-A11Y-001 names and touch targets", () => {
  after(async () => {
    await sweepSeeded(env, "P3-BW-A11Y-001");
  });

  void it("gives every interactive node a name and a target of at least 48 dp on four screens", async () => {
    const density = parseDensity(await shell("wm density"));
    const check = async (label: string): Promise<void> => {
      const nodes = interactiveNodes(await browser.getPageSource(), density);
      const violations = audit(nodes);
      run.log(
        `a11y ${label}: ${String(nodes.length)} interactive nodes, ${String(violations.length)} violation(s): ${violations.map((v) => `${v.id || v.className} (${v.problem})`).join("; ") || "none"}`,
      );
      assert.ok(nodes.length > 0, `${label}: no interactive node found (the audit would prove nothing)`);
      assert.deepEqual(violations, [], `FINDING on ${label}: needs a filed P3-BW-BUG before any allowlist entry`);
    };
    await env.launch();
    await flows.tap("welcome", BW.welcomeLogin, 60_000);
    await check("landing");

    const { name } = await lockedWithItem(env, "a11y001");
    await check("unlock");
    await flows.typeUnlock(seed.masterPassword);
    await flows.waitVaultList(60_000);
    await flows.waitItemListed(name);
    await check("vault list with one item");
    await flows.tap("open item", textContains(name));
    await check("item view");
  });
});
