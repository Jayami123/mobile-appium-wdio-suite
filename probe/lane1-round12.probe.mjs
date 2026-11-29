// Lane 1 probe round 12 (probe branch only). Gates batched in this run:
//  (a) mid-transfer drop (OFF-001/002): a 250,000,000-byte chunked upload (chunks of 104,857,600 bytes, as round 10's
//      logcat showed). The radio is cut when chunk 1 is complete and chunk 2 is in flight. The in-flight state is read
//      from the transfer directory, found by its id in the logcat (MKCOL line), not by a sleep.
//  (b) Doze resume (OFF-006): deep idle is forced during the cut and left before the restore. The server must end with
//      one intact object and the staging must be gone.
// Oracles after the restore: SHA-256 of the final object, Postgres filecache rows, the transfer directory gone (404),
// zero-length remnants at the root, and the chunk lines the app logged after the restore.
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
  currentTransferId,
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
  transferSnapshot,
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
const name = `lane1-drop-${hex}.bin`;
const DEVICE = `/sdcard/Download/${name}`;
const SIZE = 250_000_000;
const CHUNK = 104_857_600;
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

// newCommandTimeout is 180 s: a WebDriver call every few seconds keeps the session (round 11 lost it at 183 s).
async function keepAlive() {
  try {
    await driver.getPageSource();
  } catch {
    note("[keepalive] WebDriver call failed (session may be lost)");
  }
}

async function main() {
  const bytes = randomBytes(SIZE);
  const sha = createHash("sha256").update(bytes).digest("hex");
  results.uploadSha256 = sha;
  writeFileSync(join(ROOT, ".cache", name), bytes);
  note(`[file] runner file ${String(SIZE)} bytes, sha256 ${sha}`);
  await step("push", async () => {
    const push = adbRun(["push", join(ROOT, ".cache", name), DEVICE], 300_000);
    note(`[push] adb push exit=${String(push.code)}; device size ${sh(`stat -c %s ${DEVICE}`).out}`);
  });
  sh("appops set com.nextcloud.client MANAGE_EXTERNAL_STORAGE allow");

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
  // Round 11: the app reopened on its last tab (Albums). Move to All files by the nav id seen in round 4.
  const allFiles = await driver.$('android=new UiSelector().resourceId("com.nextcloud.client:id/nav_all_files")');
  if (await allFiles.isExisting()) await allFiles.click();
  await sleep(2000);

  const started = await step("upload", () => uploadFromDownload(driver, snap, tapMatching, name, note));
  results.uploadStarted = started === true;
  const t0 = Date.now();

  // (1) The transfer id from the logcat, then the transfer directory: wait for chunk 1 complete, chunk 2 not complete.
  let id;
  let cutReady = false;
  while (Date.now() - t0 < 120_000 && !cutReady) {
    id = id ?? currentTransferId(OWNER_USER);
    if (id !== undefined) {
      const s = await transferSnapshot(origin, OWNER_USER, id, auth, propfind);
      timeline.push({ phase: "pre-cut", t: Date.now() - t0, id, ...s });
      const c1 = s.chunks.find((c) => c.name.endsWith("000001"));
      const c2 = s.chunks.find((c) => c.name.endsWith("000002"));
      cutReady = c1 !== undefined && c1.len === CHUNK && (c2 === undefined || c2.len < CHUNK);
    }
    if (!cutReady) {
      await keepAlive();
      await sleep(1000);
    }
  }
  results.transferId = id ?? null;
  note(`[staging] transfer ${String(id)}; cut ready=${String(cutReady)}`);

  // (2) Cut the radio and force deep idle, hold 25 s, read the transfer directory every 2 s, dump the app at 5 s and 20 s.
  if (cutReady) {
    sh("cmd connectivity airplane-mode enable");
    sh("dumpsys deviceidle enable deep");
    const forced = sh("cmd deviceidle force-idle").out;
    const deepDuring = sh("dumpsys deviceidle get deep").out.trim();
    note(`[cut] airplane on, force-idle "${forced.slice(0, 60)}", deep during=${deepDuring}; GET while cut ok=${String(emulatorGet().ok)}`);
    results.deepDuring = deepDuring;
    const tCut = Date.now();
    let s5 = false;
    let s20 = false;
    while (Date.now() - tCut < 25_000) {
      const s = await transferSnapshot(origin, OWNER_USER, id, auth, propfind);
      timeline.push({ phase: "cut", t: Date.now() - t0, id, ...s });
      if (!s5 && Date.now() - tCut >= 5000) {
        await snap("cut-5s");
        s5 = true;
      }
      await keepAlive();
      if (!s20 && Date.now() - tCut >= 20_000) {
        await snap("cut-20s");
        s20 = true;
      }
      await sleep(2000);
    }
    // (3) Restore: leave deep idle, then the airplane mode off, then read the final state until the object lands.
    sh("cmd deviceidle unforce");
    sh("dumpsys deviceidle disable deep");
    const deepAfterLeave = sh("dumpsys deviceidle get deep").out.trim();
    sh("cmd connectivity airplane-mode disable");
    const tRestore = Date.now();
    note(`[restore] deep after leave=${deepAfterLeave}; airplane off`);
    results.deepAfterLeave = deepAfterLeave;
    let done = false;
    while (Date.now() - tRestore < 240_000 && !done) {
      const s = await transferSnapshot(origin, OWNER_USER, id, auth, propfind);
      const target = await propfind(davUrl(filesBase, name));
      timeline.push({ phase: "restore", t: Date.now() - t0, id, ...s, targetStatus: target.status });
      if (target.status === 207 || target.status === 200) done = true;
      else {
        await keepAlive();
        await sleep(2000);
      }
    }
    results.completedAfterRestore = done;
    results.restoreToCompleteMs = done ? Date.now() - tRestore : null;
    note(`[restore] completed=${String(done)} after ${String(Date.now() - tRestore)} ms`);
    await snap("restore-final");
  } else {
    sh("cmd connectivity airplane-mode disable");
    note("[cut] not done: chunk 1 was not observed complete with chunk 2 in flight (no cut)");
  }
  writeFileSync(join(ART, "staging-timeline.json"), JSON.stringify(timeline, null, 1));

  // Oracles.
  await step("oracle", async () => {
    const got = await get(davUrl(filesBase, name), auth);
    const gotSha = createHash("sha256").update(Buffer.from(got.body)).digest("hex");
    results.finalSha256Match = gotSha === sha;
    results.finalBytes = got.body.length;
    results.filecacheRows = await filecacheRowCount(pool, `files/${name}`);
    if (id !== undefined) results.transferDirAfter = (await propfind(`${origin}/remote.php/dav/uploads/${OWNER_USER}/${id}/`)).status;
    const root = parseDav(Buffer.from((await propfind(`${filesBase}/`)).body).toString("utf8"));
    results.rootRemnants = root.filter((e) => e.href.includes(hex)).map((e) => ({ name: e.href.split("/").filter(Boolean).pop(), len: e.len }));
    note(`[oracle] GET ${String(got.status)} bytes=${String(got.body.length)} sha match=${String(gotSha === sha)}; rows=${String(results.filecacheRows)}; transfer dir after=${String(results.transferDirAfter)}; root remnants=${JSON.stringify(results.rootRemnants)}`);
  });
  // The chunk lines the app logged (the post-restore part shows whether chunk 2 was re-sent or the transfer restarted).
  logcatRedacted(ART);
  const chunkRe = /ChunkedFileUploadRemoteOperation|REQUEST MKCOL|REQUEST MOVE|REQUEST PUT .*uploads|UploadFileOperation/;
  const chunkLines = adbRun(["logcat", "-d", "-v", "time"]).out.split("\n").filter((l) => chunkRe.test(l));
  writeFileSync(join(ART, "chunk-lines.txt"), chunkLines.join("\n"), "utf8");
  results.chunkLogLines = chunkLines.length;
  note(`[logcat] chunk and upload lines: ${String(chunkLines.length)}`);

  await step("cleanup", async () => {
    const del = await remove(davUrl(filesBase, name), auth);
    const gone = await get(davUrl(filesBase, name), auth);
    note(`[cleanup] DELETE ${String(del.status)}, GET after ${String(gone.status)}, rows after ${String(await filecacheRowCount(pool, `files/${name}`))}`);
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
void adbRun;
process.exitCode = exit;
