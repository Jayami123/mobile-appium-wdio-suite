import { strict as assert } from "node:assert";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { remote, type Browser } from "webdriverio";
import { Evidence } from "../../src/fixtures/evidence.js";
import { readHarnessSecrets } from "../../src/fixtures/harness-secrets.js";
import {
  airplaneModeOn,
  deepState,
  enterForcedDeepIdle,
  leaveForcedDeepIdle,
  pushRawGetRequest,
  rawGetFromEmulator,
  setAirplaneMode,
} from "../../src/fixtures/nc-offline-emulator.js";
import { keyEvent, shell } from "../../src/oracles/adb.js";
import { deepIdleProven, deepIdleRestored } from "../../src/oracles/nc-offline-doze.js";
import { assertLaneFolder, laneFoldersToSweep, newLaneFolderName } from "../../src/oracles/nc-offline-folder.js";
import { cutIsProven, type RawGetResult } from "../../src/oracles/nc-offline-network.js";
import { filecacheRowCount, openReadOnlyPool } from "../../src/oracles/postgres.js";
import { findSecretNames, type NamedSecret } from "../../src/oracles/secret-scan.js";
import {
  basicAuthorization,
  davUrl,
  get,
  mkcol,
  OWNER_USER,
  ownerFilesBase,
  propfindDepth1,
  remove,
} from "../../src/oracles/webdav.js";
import {
  assertConnected,
  enterServerAddress,
  grantAccess,
  openLoginFromFirstRun,
  startLoginFlowInWebView,
  submitCredentials,
} from "../../src/page-objects/nextcloud/login.page.js";
import {
  dismissPermissionDialogs,
  FAB_RESOURCE_ID,
  MENU_UPLOAD_FILES_ID,
  rowLocator,
  scrollDownOnce,
  scrollToTop,
} from "../../src/page-objects/nextcloud/nc-offline-files.page.js";
import { APPIUM, NEXTCLOUD_APP, NEXTCLOUD_ORIGIN_FROM_RUNNER, sessionCapabilities } from "../../wdio.conf.js";

/**
 * Lane 1 setup proofs on the CI emulator. No case verdict comes from this file. Each proof changes one piece of device
 * or server state, checks the effect, and restores the state in a finally block. after() sweeps leftover lane1- folders
 * (and fails if one survives) and runs a leak check. Waits come from probe rounds 1 to 9: the restore after airplane mode
 * took 3.0 to 3.1 s and the list settled within 2.5 s after a swipe. Every poll has a deadline; no fixed wait is an oracle.
 */

const repoRoot = process.cwd();
const artifactsDir = join(repoRoot, "artifacts", "lane1-nc-offline-sync");
const ev = new Evidence(join(artifactsDir, "infra"));
const proofs: Record<string, unknown> = {};

const secrets = readHarnessSecrets(repoRoot);
const owner: NamedSecret = { name: "OWNER_PASSWORD", value: secrets.ownerPassword };
const db: NamedSecret = { name: "DB_PASSWORD", value: secrets.dbPassword };
const auth = basicAuthorization(OWNER_USER, secrets.ownerPassword);
const filesBase = ownerFilesBase(NEXTCLOUD_ORIGIN_FROM_RUNNER);
const pool = openReadOnlyPool(secrets.dbPassword);
const folder = newLaneFolderName("infra");
assertLaneFolder(folder);

let driver: Browser | undefined;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Polls until check() is true or the deadline passes. Returns whether it became true. */
async function pollUntil(check: () => Promise<boolean>, timeoutMs: number, intervalMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await check()) return true;
    if (Date.now() >= deadline) return false;
    await sleep(intervalMs);
  }
}

async function snapshot(label: string): Promise<void> {
  if (driver === undefined) return;
  await ev.capture(label, await driver.getPageSource());
}

/** Reads the raw GET while airplane mode is on: the state is checked first, then the emulator is asked. */
async function readWhileCut(): Promise<RawGetResult> {
  assert.equal(await airplaneModeOn(), true, "airplane mode must read on after the enable");
  await sleep(3000);
  const during = await rawGetFromEmulator();
  ev.log(`GET while airplane mode on: ${during.statusLine === "" ? "unreachable" : during.statusLine}`);
  return during;
}

/** Names of the owner's root entries, from a depth-1 PROPFIND. */
async function rootEntryNames(): Promise<string[]> {
  const listing = await propfindDepth1(`${filesBase}/`, auth);
  const xml = new TextDecoder().decode(listing.body);
  const names = [...xml.matchAll(/<d:href>([^<]+)<\/d:href>/g)].map(
    (m) =>
      decodeURIComponent(m[1] ?? "")
        .replace(/\/+$/, "")
        .split("/")
        .pop() ?? "",
  );
  return [...new Set(names.filter((n) => n !== ""))];
}

void describe("lane 1 setup proofs", { concurrency: false }, () => {
  before(() => {
    mkdirSync(join(artifactsDir, "infra"), { recursive: true });
    ev.log(`isolation folder ${folder} (removed by the teardown test and swept in after())`);
  });

  void it("raw GET from the emulator reaches the server (the answer is printed, not hidden)", async () => {
    await pushRawGetRequest(repoRoot, "10.0.2.2:8080", "/status.php");
    const r = await rawGetFromEmulator();
    ev.log(`raw GET from emulator: ${r.statusLine === "" ? "no HTTP status line" : r.statusLine}`);
    assert.equal(r.ok, true, "the emulator must reach the server before any cut");
    proofs["rawGetBaseline"] = r.statusLine;
  });

  void it("airplane-mode cut: the GET fails while cut and recovers after the restore", async () => {
    const baseline = await rawGetFromEmulator();
    await setAirplaneMode(true);
    // If the read fails, the radio is restored before the error leaves this test.
    const during = await readWhileCut().catch(async (error: unknown) => {
      await setAirplaneMode(false);
      throw error;
    });
    await setAirplaneMode(false);
    const restored = await pollUntil(async () => (await rawGetFromEmulator()).ok, 60_000, 3000);
    assert.equal(restored, true, "the GET must recover within 60 s of the restore");
    const after = await rawGetFromEmulator();
    assert.equal(await airplaneModeOn(), false, "airplane mode must read off after the restore");
    assert.equal(cutIsProven(baseline, during, after), true, "the cut is proven only for 200, unreachable, 200");
    proofs["airplaneCut"] = {
      baseline: baseline.statusLine,
      during: during.statusLine || "unreachable",
      restored: true,
    };
  });

  void it("deep-idle window: deep reads IDLE after the forced entry and ACTIVE after the restore", async () => {
    const before = await deepState();
    const window = await enterForcedDeepIdle().catch(async (error: unknown) => {
      await leaveForcedDeepIdle();
      throw error;
    });
    const left = await leaveForcedDeepIdle();
    assert.equal(
      deepIdleProven(before, window.forceOutput, window.during),
      true,
      `deep idle not proven: ${window.forceOutput.trim()}`,
    );
    assert.equal(deepIdleRestored(left), true, "deep idle must be restored to ACTIVE");
    proofs["deepIdle"] = { before, during: window.during, afterRestore: left };
  });

  void it("login through the Lane 0 route; permission dialogs cleared by id; FAB menu offers Upload files", async () => {
    // A clean install state: the earlier spec file may have left the app logged in (the first-run screen would be absent).
    await shell("pm clear com.nextcloud.client");
    driver = await remote({
      hostname: APPIUM.hostname,
      port: APPIUM.port,
      path: APPIUM.path,
      logLevel: "warn",
      capabilities: sessionCapabilities(NEXTCLOUD_APP),
    });
    // After a data reset the notification prompt covers the first-run screen (run 46235163733): clear it first.
    await dismissPermissionDialogs(driver, ev);
    await openLoginFromFirstRun(driver, ev);
    await enterServerAddress(driver, ev, "http://10.0.2.2:8080");
    await startLoginFlowInWebView(driver, ev);
    await submitCredentials(driver, ev, OWNER_USER, secrets.ownerPassword);
    await grantAccess(driver, ev);
    await assertConnected(driver, ev);
    // The login WebView stays on top after "Account connected" (probe round 1): bring the app forward.
    await shell("am start -n com.nextcloud.client/com.nmc.android.ui.LauncherActivity");
    await sleep(6000);
    proofs["permissionDialogsCleared"] = await dismissPermissionDialogs(driver, ev);
    await snapshot("file-list");
    await scrollToTop();
    const fab = await driver.$(`android=new UiSelector().resourceId("${FAB_RESOURCE_ID}")`);
    assert.equal(await fab.isExisting(), true, "the FAB must be present at the top of the list");
    await fab.click();
    await sleep(1500);
    const item = await driver.$(`android=new UiSelector().resourceId("${MENU_UPLOAD_FILES_ID}")`);
    assert.equal(await item.isExisting(), true, "the FAB menu must offer Upload files");
    await snapshot("fab-menu");
    await keyEvent(4);
    await sleep(1500);
  });

  void it("the isolation folder appears by its Filename row (no text search)", async () => {
    assert.ok(driver !== undefined, "the session must be open");
    const made = await mkcol(davUrl(filesBase, folder), auth);
    assert.equal(made.status, 201, "MKCOL of the isolation folder must return 201");
    await scrollToTop();
    const current = driver;
    const found = await pollUntil(
      async () => {
        if (await (await current.$(rowLocator(folder))).isExisting()) return true;
        await scrollDownOnce();
        return false;
      },
      60_000,
      1000,
    );
    await snapshot("row-found");
    assert.equal(found, true, "the folder row must be found by its Filename id within 60 s");
    proofs["rowFound"] = folder;
  });

  void it("teardown: the folder answers 404 and no filecache row remains at its path", async () => {
    const del = await remove(davUrl(filesBase, folder), auth);
    assert.ok(del.status === 204 || del.status === 200, `DELETE must succeed, got ${String(del.status)}`);
    const gone = await get(davUrl(filesBase, folder), auth);
    assert.equal(gone.status, 404, "the folder must answer 404");
    assert.equal(await filecacheRowCount(pool, `files/${folder}`), 0, "no filecache row may remain at the folder path");
    if (driver !== undefined) {
      await driver.deleteSession();
      driver = undefined;
    }
  });

  after(async () => {
    if (driver !== undefined) await driver.deleteSession().catch(() => undefined);
    // Final sweep: every lane1- folder at the owner's root is removed; a survivor fails the run.
    for (const name of laneFoldersToSweep(await rootEntryNames())) {
      const del = await remove(davUrl(filesBase, name), auth);
      ev.log(`sweep removed ${name}: DELETE ${String(del.status)}`);
    }
    const survivors = laneFoldersToSweep(await rootEntryNames());
    // Leak check: airplane mode off, the emulator reaches the server, deep idle reads ACTIVE.
    const airplaneOn = await airplaneModeOn();
    const reachesServer = (await rawGetFromEmulator()).ok;
    const deep = await deepState();
    proofs["sweepSurvivors"] = survivors;
    proofs["leakCheck"] = { airplaneOn, reachesServer, deepState: deep };
    writeFileSync(join(artifactsDir, "infra-proofs.json"), JSON.stringify(proofs, null, 2), "utf8");
    await pool.end();
    // Fail closed: scan every artifact file for the credential values before anything is uploaded.
    const hits = scanArtifacts(artifactsDir);
    assert.deepEqual(hits, [], `credential variables found in artifacts: ${hits.join(", ")}`);
    assert.deepEqual(survivors, [], `lane1 folders survived the sweep: ${survivors.join(", ")}`);
    assert.equal(airplaneOn, false, "airplane mode must be off after the proofs");
    assert.equal(reachesServer, true, "the emulator must reach the server after the proofs");
    assert.equal(deep, "ACTIVE", "deep idle must read ACTIVE after the proofs");
  });
});

function scanArtifacts(dir: string): string[] {
  const names = new Set<string>();
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      for (const n of scanArtifacts(path)) names.add(n);
    } else {
      for (const n of findSecretNames(new Uint8Array(readFileSync(path)), [owner, db])) names.add(`${entry}:${n}`);
    }
  }
  return [...names];
}
