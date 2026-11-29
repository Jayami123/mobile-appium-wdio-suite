// Lane 1 probe round 9 (probe branch only). Gates batched in this run:
//  (a) chunk threshold: the 100,000,000-byte upload is predicted from android-library 2.27.0 source:
//      Wi-Fi (server max unknown) -> 40,960,000-byte chunks [40960000, 40960000, 18080000]
//      mobile (server max unknown) -> 10,240,000-byte chunks, 10 chunks [10240000 x9, 7840000]
//      The observed staging chunks in the server's uploads area decide which branch ran.
//  (b) in-flight detection and upload entry: the local browser path ("Upload files") is walked with dumps, and the
//      staging area is polled once a second, with no fixed sleep as the oracle.
//  (c) offline-queue / keep-offline recon: the per-row "More menu" on the seeded row is opened and its items recorded.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { remote } from "webdriverio";
import { readHarnessSecrets } from "../dist-test/src/fixtures/harness-secrets.js";
import { APPIUM, NEXTCLOUD_APP, NEXTCLOUD_ORIGIN_FROM_RUNNER, sessionCapabilities } from "../dist-test/wdio.conf.js";
import {
  assertConnected,
  enterServerAddress,
  grantAccess,
  openLoginFromFirstRun,
  startLoginFlowInWebView,
  submitCredentials,
} from "../dist-test/src/page-objects/nextcloud/login.page.js";
import {
  basicAuthorization,
  davUrl,
  get,
  OWNER_USER,
  ownerFilesBase,
  propfindDepth1,
  put,
  remove,
} from "../dist-test/src/oracles/webdav.js";
import { filecacheRowCount, openReadOnlyPool } from "../dist-test/src/oracles/postgres.js";
import {
  adbRun,
  back,
  clearPermissionDialogs,
  filenameRowSelector,
  logcatRedacted,
  makeEmulatorGet,
  makeLog,
  makeSnap,
  makeTapMatching,
  centerOf,
  overflowButtonForRow,
  ROOT,
  scanArtifacts,
  scrollToRow,
  sh,
  sleep,
  summarize,
} from "./lane1-helpers.mjs";

const ART = join(ROOT, "artifacts", "lane1-probe");
const log = makeLog(ART);
const { note } = log;
const results = {};
const secrets = readHarnessSecrets(ROOT);
const auth = basicAuthorization(OWNER_USER, secrets.ownerPassword);
const origin = NEXTCLOUD_ORIGIN_FROM_RUNNER;
const filesBase = ownerFilesBase(origin);
const uploadsBase = `${origin}/remote.php/dav/uploads/${OWNER_USER}/`;
const hex = Math.random().toString(16).slice(2, 10);
const seedName = `lane1-recon-${hex}.txt`;
const chunkName = `lane1-chunk-${hex}.bin`;
const DEVICE_PATH = `/sdcard/Download/${chunkName}`;
const CHUNK_BYTES = 100_000_000;
const EXPECT_WIFI = [40960000, 40960000, 18080000];
const EXPECT_MOBILE = [...Array(9).fill(10240000), 7840000];
const emulatorGet = makeEmulatorGet();
const pool = openReadOnlyPool(secrets.dbPassword);

// WebDAV listing without a parser library: hrefs and content lengths, one response at a time.
function parseDav(text) {
  return text.split("<d:response>").slice(1).map((chunk) => ({
    href: (/<d:href>([^<]+)<\/d:href>/.exec(chunk) ?? [])[1] ?? "",
    len: Number((/<d:getcontentlength>(\d+)<\/d:getcontentlength>/.exec(chunk) ?? [])[1] ?? -1),
  }));
}
const textOf = (bytes) => Buffer.from(bytes).toString("utf8");

let driver;
const snap = (label) => makeSnap(driver, log)(label);
async function step(label, body) {
  try {
    return await body();
  } catch (error) {
    note(`[${label}] STEP ERROR: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
}

async function main() {
  // 0. Source-derived prediction and runner-side file.
  note(`[predict] wifi chunks ${JSON.stringify(EXPECT_WIFI)} (sum ${EXPECT_WIFI.reduce((a, b) => a + b, 0)})`);
  note(`[predict] mobile chunks count ${String(EXPECT_MOBILE.length)} (sum ${EXPECT_MOBILE.reduce((a, b) => a + b, 0)})`);
  const bytes = Buffer.alloc(CHUNK_BYTES);
  for (let i = 0; i < CHUNK_BYTES; i += 1) bytes[i] = (i * 2654435761) & 0xff; // deterministic, not secret
  const localPath = join(ROOT, ".cache", chunkName);
  writeFileSync(localPath, bytes);
  const sha = createHash("sha256").update(bytes).digest("hex");
  results.uploadSha256 = sha;
  results.uploadBytes = CHUNK_BYTES;
  note(`[file] runner file ${String(bytes.length)} bytes, sha256 ${sha}`);

  // 1. Server capabilities for the chunk size (read, not guessed).
  await step("capabilities", async () => {
    const r = await fetch(`${origin}/ocs/v2.php/cloud/capabilities?format=json`, {
      headers: { Authorization: auth, "OCS-APIRequest": "true" },
    });
    const body = await r.json();
    const files = body?.ocs?.data?.capabilities?.files ?? {};
    writeFileSync(join(ART, "capabilities-files.json"), JSON.stringify(files, null, 1));
    const chunkKeys = Object.keys(files).filter((k) => /chunk|bigfile/i.test(k));
    note(`[capabilities] status ${r.status}; chunk-related keys: ${JSON.stringify(chunkKeys.map((k) => [k, files[k]]))}`);
    results.capabilityChunkKeys = chunkKeys;
  });

  // 2. Push the file to device storage (adb push from the runner) and confirm its size on the device.
  await step("push", async () => {
    const push = adbRun(["push", localPath, DEVICE_PATH], 240_000);
    note(`[push] adb push exit=${String(push.code)} ${push.out.slice(0, 120)}`);
    const size = sh(`stat -c %s ${DEVICE_PATH}`).out;
    note(`[push] device size ${size} (expect ${String(CHUNK_BYTES)})`);
  });
  // Storage access for the local browser, granted without UI (test setup, not an APK change).
  for (const cmd of [
    "appops set com.nextcloud.client MANAGE_EXTERNAL_STORAGE allow",
    "pm grant com.nextcloud.client android.permission.READ_EXTERNAL_STORAGE",
    "pm grant com.nextcloud.client android.permission.READ_MEDIA_IMAGES",
  ]) {
    const r = sh(cmd);
    note(`[grant] $ ${cmd} -> exit=${String(r.code)} out=${r.out.slice(0, 120)}`);
  }
  note(`[net] route to 10.0.2.2: ${sh("ip route get 10.0.2.2").out.replace(/\s+/g, " ").slice(0, 160)}`);
  note(`[net] active default: ${sh("dumpsys connectivity | grep -i 'active default' | head -3").out.replace(/\s+/g, " ").slice(0, 240)}`);

  // 3. Login through the Lane 0 route, bring the app forward, clear dialogs.
  driver = await remote({
    hostname: APPIUM.hostname,
    port: APPIUM.port,
    path: APPIUM.path,
    logLevel: "warn",
    capabilities: sessionCapabilities(NEXTCLOUD_APP),
  });
  await openLoginFromFirstRun(driver, log.ev);
  await enterServerAddress(driver, log.ev, "http://10.0.2.2:8080");
  await startLoginFlowInWebView(driver, log.ev);
  await submitCredentials(driver, log.ev, OWNER_USER, secrets.ownerPassword);
  await grantAccess(driver, log.ev);
  await assertConnected(driver, log.ev);
  note("[login] connected through the Lane 0 route");
  sh("am start -n com.nextcloud.client/com.nmc.android.ui.LauncherActivity");
  await sleep(6000);
  await clearPermissionDialogs(driver, log);
  const tapMatching = makeTapMatching(snap, log);

  // 4. Seed a root file, find its row by the Filename id, and open its per-row "More menu" (offline-gate recon).
  await step("more-menu", async () => {
    const seed = await put(davUrl(filesBase, seedName), auth, Buffer.alloc(4096, 7));
    note(`[seed] PUT ${seedName} status=${seed.status}`);
    const found = await scrollToRow(driver, log, seedName, "more-menu");
    const xml = await snap("more-menu-list");
    const nodes = summarize(xml);
    const btn = overflowButtonForRow(nodes, seedName);
    note(`[more-menu] row found=${found}; overflow for the row: ${JSON.stringify(btn ?? null)}`);
    if (btn !== undefined) {
      const c = centerOf(btn.bounds);
      sh(`input tap ${c.x} ${c.y}`);
      await sleep(1500);
      const menu = await snap("more-menu-open");
      const items = summarize(menu).filter((n) => n.text).map((n) => n.text);
      note(`[more-menu] items: ${JSON.stringify(items)}`);
      results.moreMenuItems = items;
      back();
      await sleep(1500);
      await snap("more-menu-closed");
    }
  });

  // 5. Upload path through the FAB: "Upload files" (menu_upload_files), then the local browser.
  await step("upload-entry", async () => {
    // The FAB hides while the list is scrolled down (round 7): scroll back to the top first.
    sh("input swipe 160 200 160 480 400");
    await sleep(2500);
    const fab = await driver.$('android=new UiSelector().resourceId("com.nextcloud.client:id/fab_main")');
    await snap("upload-fab-before");
    await fab.click();
    await sleep(1500);
    const item = await driver.$('android=new UiSelector().resourceId("com.nextcloud.client:id/menu_upload_files")');
    await item.click();
    note("[upload] tapped menu_upload_files (id from dump)");
    await sleep(2500);
    const xml = await snap("upload-local-browser");
    const prompt = xml.includes("com.nextcloud.client:id/allFilesAccess") || xml.includes("com.nextcloud.client:id/mediaReadOnly");
    note(`[upload] storage prompt on screen: ${prompt}`);
    if (prompt) {
      await driver.$('android=new UiSelector().resourceId("com.nextcloud.client:id/allFilesAccess")').click().catch(() => undefined);
      note("[upload] tapped allFilesAccess (id from dump)");
      await sleep(2500);
      await snap("upload-after-storage-prompt");
    }
    await tapMatching("upload-open-download", /^Download$/);
    await tapMatching("upload-pick-file", new RegExp(chunkName.replace(/\./g, "\\.")));
    await snap("upload-after-pick");
    const confirmed = await tapMatching("upload-confirm", /^(Upload|Done|OK)$/i);
    note(`[upload] confirm tapped=${confirmed}`);
    results.uploadStartedAt = Date.now();
  });

  // 6. Poll the server's staging area once a second (in-flight oracle), then the final object.
  await step("staging-poll", async () => {
    const timeline = [];
    const started = Date.now();
    let completed = false;
    while (Date.now() - started < 120_000) {
      const top = await propfindDepth1(uploadsBase, auth);
      const dirs = parseDav(textOf(top.body)).filter((e) => e.href.replace(/\/+$/, "") !== new URL(uploadsBase).pathname.replace(/\/+$/, "")).map((e) => e.href);
      const chunks = [];
      for (const d of dirs) {
        const sub = await propfindDepth1(`${origin}${d.startsWith("/") ? d : `/${d}`}`, auth);
        for (const e of parseDav(textOf(sub.body))) if (!e.href.endsWith(`${d.replace(/\/+$/, "")}/`)) chunks.push({ href: e.href.split("/").filter(Boolean).pop(), len: e.len });
      }
      const target = await propfindDepth1(davUrl(filesBase, chunkName), auth);
      timeline.push({ t: Date.now() - started, transferDirs: dirs.length, chunks, targetStatus: target.status });
      if (target.status === 207 || target.status === 200) {
        completed = true;
        break;
      }
      await sleep(1000);
    }
    writeFileSync(join(ART, "staging-timeline.json"), JSON.stringify(timeline, null, 1));
    // The largest set observed during the poll (a 1 s poll can catch a partial set early).
    const best = timeline.reduce((a, b) => (b.chunks.length > a.chunks.length ? b : a), { chunks: [] });
    const lens = best.chunks.map((c) => c.len);
    note(`[staging] completed=${completed}; first observed chunk lengths: ${JSON.stringify(lens)}`);
    results.stagingCompleted = completed;
    results.observedChunkLengths = lens;
    results.chunkBranch = JSON.stringify(lens) === JSON.stringify(EXPECT_WIFI)
      ? "wifi (40960000 chunks) confirmed"
      : JSON.stringify(lens) === JSON.stringify(EXPECT_MOBILE.slice(0, lens.length))
        ? "mobile (10240000 chunks) confirmed"
        : "matches neither prediction";
    note(`[staging] chunk branch: ${results.chunkBranch}`);
    await snap("upload-final-screen");
  });

  // 7. Oracle: the final object's bytes match, and Postgres holds one row at its path.
  await step("oracle", async () => {
    const got = await get(davUrl(filesBase, chunkName), auth);
    const gotSha = createHash("sha256").update(Buffer.from(got.body)).digest("hex");
    note(`[oracle] GET status=${String(got.status)} bytes=${String(got.body.length)} sha256 match=${String(gotSha === sha)}`);
    results.finalSha256Match = gotSha === sha;
    const rows = await filecacheRowCount(pool, `files/${chunkName}`);
    note(`[oracle] filecache rows at files/${chunkName}: ${String(rows)}`);
    results.filecacheRows = rows;
  });

  // 8. Cleanup: remove the target and the seed, prove 404 and zero filecache rows, delete the device and runner copies.
  await step("cleanup", async () => {
    for (const name of [chunkName, seedName]) {
      const del = await remove(davUrl(filesBase, name), auth);
      const gone = await get(davUrl(filesBase, name), auth);
      note(`[cleanup] ${name}: DELETE ${String(del.status)}, GET after ${String(gone.status)}`);
    }
    note(`[cleanup] filecache rows after delete: ${String(await filecacheRowCount(pool, `files/${chunkName}`))}`);
    sh(`rm -f ${DEVICE_PATH}`);
    try {
      unlinkSync(localPath);
    } catch {
      note("[cleanup] runner copy already gone");
    }
  });
  await step("session-close", async () => {
    await driver.deleteSession();
  });
}

let exit = 0;
try {
  await main();
} catch (error) {
  exit = 1;
  note(`[fatal] ${error instanceof Error ? error.message : String(error)}`);
  if (driver !== undefined) await driver.deleteSession().catch(() => undefined);
}

const finalGet = emulatorGet();
note(`[leak-check] final GET ok=${String(finalGet.ok)}`);
if (!finalGet.ok) exit = 1;
logcatRedacted(ART);
writeFileSync(join(ART, "probe-results.json"), JSON.stringify(results, null, 1));
await pool.end();
const hits = scanArtifacts(join(ROOT, "artifacts"), [
  { name: "OWNER_PASSWORD", value: secrets.ownerPassword },
  { name: "DB_PASSWORD", value: secrets.dbPassword },
]);
if (hits.length > 0) {
  note(`[scan] credential values found in artifacts: ${hits.join(", ")}`);
  exit = 1;
}
void readFileSync;
void filenameRowSelector;
process.exitCode = exit;
