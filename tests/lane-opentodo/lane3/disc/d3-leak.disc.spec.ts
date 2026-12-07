import { browser } from "@wdio/globals";
import { shell } from "../../../../src/oracles/adb.js";
import { scanDataDir, type DataScan } from "../../../../src/mobile/opentodo/data-scan.js";
import { forceStop } from "../../../../src/mobile/opentodo/display.js";
import { OT_PROXY_PORT } from "../../../../src/mobile/opentodo/fault-proxy.js";
import { closeKit, login, openApp, openKit, sleep, withCase, type Kit } from "../../../../src/mobile/opentodo/kit.js";
import { OTX } from "../../../../src/mobile/opentodo/lane1-screens.js";
import { removeTasksTitled, sentinel } from "../../../../src/mobile/opentodo/sentinel.js";
import { smokeSeedFor } from "../../../../src/mobile/opentodo/seed.js";
import { OT, settingsSteps } from "../../../../src/mobile/opentodo/screens.js";
import { waitReady } from "../../../../src/mobile/ready.js";
import { tapOn } from "../../../../src/mobile/typing.js";
import { PKG } from "../../lane2/helpers.js";
import { discDump, discNote, discStop } from "./support.js";

/**
 * TEMPORARY discovery (remove before the PR is marked ready). OpenTodo lane 3, job p3-ot-l3-disc-b, probe d3 (LEAK-001).
 * Two exits, each with its own sentinel task: (A) plain sign out from Settings, found only through a sign-out text in the
 * same page-source dump (no sign-out selector is proven in lane code), (B) sign out everywhere through REST (proven: lane 1
 * SESS-001). After each exit: wait, force-stop, relaunch, wait, force-stop, then a raw-byte scan of app_webview and of
 * shared_prefs. The encrypted account is NOT used here: its setup is PARTIAL (lane 2 enc.spec.ts). Each scan is recorded per
 * file; nothing is deleted.
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

const WEBVIEW = `/data/data/${PKG}/app_webview`;
const PREFS = `/data/data/${PKG}/shared_prefs`;

function summarise(label: string, scan: DataScan, sentinel: string): void {
  const hits = scan.hits.filter((h) => h.sentinel === sentinel);
  discNote(kit, `${label} readable`, String(scan.readable));
  discNote(kit, `${label} files listed`, String(scan.files.length));
  discNote(
    kit,
    `${label} files holding the sentinel`,
    JSON.stringify(hits.map((h) => ({ file: h.file.replace(`/data/data/${PKG}/`, ""), count: h.count }))),
  );
  const onlyLog = hits.length > 0 && hits.every((h) => /leveldb\/[^/]*\.log$/.test(h.file));
  discNote(kit, `${label} only an uncompacted leveldb .log holds it`, String(onlyLog));
}

/** Waits, force-stops, relaunches (no data clear), waits, force-stops, then scans both directories by raw bytes. */
async function relaunchAndScan(label: string, sentinel: string): Promise<void> {
  await sleep(120_000);
  await forceStop(PKG);
  await shell(`am start -n ${PKG}/.MainActivity 2>&1; true`);
  await sleep(60_000);
  await forceStop(PKG);
  summarise(`${label} app_webview`, await scanDataDir(WEBVIEW, [sentinel]), sentinel);
  summarise(`${label} shared_prefs`, await scanDataDir(PREFS, [sentinel]), sentinel);
}

describe("DISC d3 LEAK-001: task text after sign out", () => {
  it("A: plain sign out from Settings, then the raw-byte scan after a relaunch", async () => {
    await withCase(kit, "P3-OT-LEAK-001", async (c) => {
      const title = sentinel(c.prefix, "plain");
      const owner = await login(kit, "owner");
      c.cleanup.add("remove the sentinel row", async () => {
        await removeTasksTitled(owner, title);
      });
      await owner.createTask({ title });
      await openApp(browser, kit, "owner");
      await waitReady(browser, async () => (await browser.$(OTX.task(title)).isDisplayed()) || undefined, {
        what: "sentinel row on the phone",
        timeoutMs: 120_000,
      });
      const viaProxy = smokeSeedFor(kit.seed, "owner", `http://127.0.0.1:${String(OT_PROXY_PORT)}`);
      for (const step of settingsSteps(browser, viaProxy, kit.common).slice(1)) {
        await kit.run.step(browser, step);
      }
      const source = await discDump(browser, "d3-a-settings");
      const texts = [...source.matchAll(/text="([^"]*[Ss]ign out[^"]*)"/g)].map((m) => m[1] ?? "");
      discNote(kit, "d3 A sign-out texts in the Settings dump", JSON.stringify(texts));
      const label = texts.find((t) => /^[A-Za-z0-9 ._-]+$/.test(t));
      if (label === undefined) {
        discStop(
          kit,
          "d3 A plain sign out",
          "no sign-out text in the Settings dump, or only text outside the selector set",
        );
        return;
      }
      await tapOn(browser, OTX.textContains(label), { ...kit.common, name: "sign out (text from the dump)" });
      await waitReady(browser, async () => (await browser.$(OT.email).isDisplayed()) || undefined, {
        what: "sign-in form after plain sign out",
        timeoutMs: 120_000,
      });
      discNote(kit, "d3 A sign-in form shown", "true");
      await relaunchAndScan("d3 A", title);
    });
  });

  it("B: sign out everywhere through REST, then the raw-byte scan after a relaunch", async () => {
    await withCase(kit, "P3-OT-LEAK-001", async (c) => {
      const title = sentinel(c.prefix, "everywhere");
      const owner = await login(kit, "owner");
      c.cleanup.add("remove the sentinel row", async () => {
        await removeTasksTitled(owner, title);
      });
      await owner.createTask({ title });
      await openApp(browser, kit, "owner");
      await waitReady(browser, async () => (await browser.$(OTX.task(title)).isDisplayed()) || undefined, {
        what: "sentinel row on the phone",
        timeoutMs: 120_000,
      });
      const fresh = await login(kit, "owner");
      const out = await fresh.signOutEverywhere();
      discNote(kit, "d3 B sign out everywhere status", String(out.status));
      await waitReady(browser, async () => (await browser.$(OT.email).isDisplayed()) || undefined, {
        what: "sign-in form after sign out everywhere (next contact)",
        timeoutMs: 180_000,
      }).catch(() => {
        discNote(kit, "d3 B sign-in form", "not shown within 180 s; the scan still runs, and says so");
      });
      await relaunchAndScan("d3 B", title);
    });
  });
});
