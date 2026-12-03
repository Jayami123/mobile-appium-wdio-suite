// Lane 1 probe round 10 (probe branch only). Gates batched in this run:
//  (a) chunk threshold and chunk size: the server reports chunked_upload max_size 104857600 (round 9). The library
//      source gives chunkSize = max(serverMax, MIN) = 104857600, and a file larger than that is chunked. For a
//      250,000,000-byte file the prediction is [104857600, 104857600, 40284800] (three chunks).
//  (b) mid-transfer drop (OFF-001/002 primitive): the radio is cut when the first chunk is observed in staging, held
//      for 20 s while the server's staging is read from the runner, then restored. The final state is read from the
//      server: SHA-256, Postgres filecache rows, leftover staging entries, zero-length remnants at the root.
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, unlinkSync, writeFileSync } from "node:fs";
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
  remove,
} from "../dist-test/src/oracles/webdav.js";
import { filecacheRowCount, openReadOnlyPool } from "../dist-test/src/oracles/postgres.js";
import {
  adbRun,
  clearPermissionDialogs,
  logcatRedacted,
  makeEmulatorGet,
  makeLog,
  makeSnap,
  makeTapMatching,
  parseDav,
  ROOT,
  scanArtifacts,
  sh,
  sleep,
  stagingSnapshot,
  uploadFromDownload,
} from "./lane1-helpers.mjs";

const ART = join(ROOT, "artifacts", "lane1-probe");
const log = makeLog(ART);
const { note } = log;
const results = {};
const secrets = readHarnessSecrets(ROOT);
const auth = basicAuthorization(OWNER_USER, secrets.ownerPassword);
const origin = NEXTCLOUD_ORIGIN_FROM_RUNNER;
const filesBase = ownerFilesBase(origin);
const hex = randomBytes(4).toString("hex");
const name = `lane1-chunk-${hex}.bin`;
const DEVICE = `/sdcard/Download/${name}`;
const SIZE = 250_000_000;
const EXPECT = [104857600, 104857600, 40284800];
const emulatorGet = makeEmulatorGet();
const pool = openReadOnlyPool(secrets.dbPassword);
const timeline = [];
const propfind = (url) => propfindDepth1(url, auth);

let driver;
const snap = (label) => makeSnap(driver, log)(label);
const tapMatching = (label, regex) => makeTapMatching(snap, log)(label, regex);
async function step(label, body) {
  try {
    return await body();
  } catch (error) {
    note(`[${label}] STEP ERROR: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
}

async function main() {
  note(`[predict] chunk sizes ${JSON.stringify(EXPECT)} (sum ${String(EXPECT.reduce((a, b) => a + b, 0))})`);
  const bytes = randomBytes(SIZE);
  const sha = createHash("sha256").update(bytes).digest("hex");
  results.uploadSha256 = sha;
  results.uploadBytes = SIZE;
  writeFileSync(join(ROOT, ".cache", name), bytes);
  note(`[file] runner file ${String(SIZE)} bytes, sha256 ${sha}`);

  await step("capabilities", async () => {
    const r = await fetch(`${origin}/ocs/v2.php/cloud/capabilities?format=json`, {
      headers: { Authorization: auth, "OCS-APIRequest": "true" },
    });
    const body = await r.json();
    const chunked = body?.ocs?.data?.capabilities?.files?.chunked_upload;
    note(`[capabilities] chunked_upload ${JSON.stringify(chunked)}`);
    results.serverChunkedUpload = chunked;
  });

  await step("push", async () => {
    const push = adbRun(["push", join(ROOT, ".cache", name), DEVICE], 300_000);
    note(`[push] adb push exit=${String(push.code)}`);
    note(`[push] device size ${sh(`stat -c %s ${DEVICE}`).out} (expect ${String(SIZE)})`);
  });
  sh("appops set com.nextcloud.client MANAGE_EXTERNAL_STORAGE allow");
  sh("pm grant com.nextcloud.client android.permission.READ_MEDIA_IMAGES");

  // Login through the Lane 0 route, bring the app forward, clear the permission dialogs by id.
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

  const started = await step("upload", () => uploadFromDownload(driver, snap, tapMatching, name, note));
  results.uploadStarted = started === true;
  const t0 = Date.now();

  // (1) Wait for the first chunk in staging (deadline 90 s), reading the server from the runner once a second.
  let firstChunk;
  while (Date.now() - t0 < 90_000 && firstChunk === undefined) {
    const s = await stagingSnapshot(origin, OWNER_USER, auth, propfind);
    timeline.push({ phase: "pre-cut", t: Date.now() - t0, ...s });
    if (s.chunks.some((c) => c.len > 0)) firstChunk = s;
    else await sleep(1000);
  }
  note(`[staging] first chunk observed: ${firstChunk ? JSON.stringify(firstChunk.chunks) : "none within 90 s"}`);
  results.firstChunkLengths = firstChunk ? firstChunk.chunks.map((c) => c.len) : [];

  // (2) Cut the radio while the server is mid-transfer, hold 20 s, read staging every 2 s, dump the app at 5 s and 18 s.
  if (firstChunk !== undefined) {
    sh("cmd connectivity airplane-mode enable");
    const tCut = Date.now();
    note(`[cut] airplane on at t=${String(tCut - t0)} ms; GET while cut ok=${emulatorGet().ok}`);
    let snapped5 = false;
    let snapped18 = false;
    while (Date.now() - tCut < 20_000) {
      const s = await stagingSnapshot(origin, OWNER_USER, auth, propfind);
      timeline.push({ phase: "cut", t: Date.now() - t0, ...s });
      if (!snapped5 && Date.now() - tCut >= 5000) {
        await snap("cut-5s");
        snapped5 = true;
      }
      if (!snapped18 && Date.now() - tCut >= 18_000) {
        await snap("cut-18s");
        snapped18 = true;
      }
      await sleep(2000);
    }
    sh("cmd connectivity airplane-mode disable");
    const tRestore = Date.now();
    note(`[cut] airplane off at t=${String(tRestore - t0)} ms`);
    // (3) Restore: wait for the final object (207) or the deadline (240 s).
    let done = false;
    while (Date.now() - tRestore < 240_000 && !done) {
      const s = await stagingSnapshot(origin, OWNER_USER, auth, propfind);
      const target = await propfind(davUrl(filesBase, name));
      timeline.push({ phase: "restore", t: Date.now() - t0, ...s, targetStatus: target.status });
      if (target.status === 207 || target.status === 200) done = true;
      else await sleep(2000);
    }
    results.restoreToCompleteMs = done ? Date.now() - tRestore : null;
    results.completedAfterRestore = done;
    note(`[restore] completed=${String(done)} after ${String(Date.now() - tRestore)} ms`);
    await snap("restore-final");
  }

  writeFileSync(join(ART, "staging-timeline.json"), JSON.stringify(timeline, null, 1));

  // (4) Oracles: bytes and SHA-256, Postgres rows, leftover staging, zero-length remnants at the root.
  await step("oracle", async () => {
    const got = await get(davUrl(filesBase, name), auth);
    const gotSha = createHash("sha256").update(Buffer.from(got.body)).digest("hex");
    note(`[oracle] GET status=${String(got.status)} bytes=${String(got.body.length)} sha256 match=${String(gotSha === sha)}`);
    results.finalSha256Match = gotSha === sha;
    results.finalBytes = got.body.length;
    results.filecacheRows = await filecacheRowCount(pool, `files/${name}`);
    const leftover = await stagingSnapshot(origin, OWNER_USER, auth, propfind);
    results.stagingDirsAfter = leftover.dirs;
    const root = parseDav(Buffer.from((await propfind(`${filesBase}/`)).body).toString("utf8"));
    results.rootRemnants = root.filter((e) => e.href.includes(hex)).map((e) => ({ name: e.href.split("/").filter(Boolean).pop(), len: e.len }));
    note(`[oracle] filecache rows=${String(results.filecacheRows)}; staging dirs after=${String(leftover.dirs)}; root remnants=${JSON.stringify(results.rootRemnants)}`);
  });

  // (5) Cleanup.
  await step("cleanup", async () => {
    const del = await remove(davUrl(filesBase, name), auth);
    const gone = await get(davUrl(filesBase, name), auth);
    note(`[cleanup] DELETE ${String(del.status)}, GET after ${String(gone.status)}, filecache rows after ${String(await filecacheRowCount(pool, `files/${name}`))}`);
    sh(`rm -f ${DEVICE}`);
    try {
      unlinkSync(join(ROOT, ".cache", name));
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
note(`[leak-check] airplane off and final GET ok=${String(finalGet.ok)}`);
if (!finalGet.ok) exit = 1;
logcatRedacted(ART);
writeFileSync(join(ART, "probe-results.json"), JSON.stringify(results, null, 1));
await pool.end();
mkdirSync(ART, { recursive: true });
const hits = scanArtifacts(join(ROOT, "artifacts"), [
  { name: "OWNER_PASSWORD", value: secrets.ownerPassword },
  { name: "DB_PASSWORD", value: secrets.dbPassword },
]);
if (hits.length > 0) {
  note(`[scan] credential values found in artifacts: ${hits.join(", ")}`);
  exit = 1;
}
process.exitCode = exit;
