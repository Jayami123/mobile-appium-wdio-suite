import { strict as assert } from "node:assert";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { remote, type Browser } from "webdriverio";
import { Evidence } from "../../src/fixtures/evidence.js";
import { readHarnessSecrets } from "../../src/fixtures/harness-secrets.js";
import {
  airplaneModeOn,
  pushRawGetRequest,
  rawGetFromEmulator,
  readLogcat,
  setAirplaneMode,
} from "../../src/fixtures/nc-offline-emulator.js";
import { adb, shell } from "../../src/oracles/adb.js";
import { laneFoldersToSweep } from "../../src/oracles/nc-offline-folder.js";
import {
  chunkResultsFromLogcat,
  chunksCompleteInOrder,
  expectedChunkSizes,
  transferIdFromLogcat,
  uploadFinishedOk,
} from "../../src/oracles/nc-offline-upload.js";
import {
  deferredVerdict,
  passVerdict,
  type Lane1Verdict,
  verdictsJson,
} from "../../src/oracles/nc-offline-verdicts.js";
import { filecacheRowCount, openReadOnlyPool } from "../../src/oracles/postgres.js";
import { findSecretNames, type NamedSecret } from "../../src/oracles/secret-scan.js";
import {
  basicAuthorization,
  davUrl,
  get,
  OWNER_USER,
  ownerFilesBase,
  propfindDepth1,
  remove,
} from "../../src/oracles/webdav.js";
import {
  assertConnected,
  enterServerAddress,
  LOGIN_BUTTON_RESOURCE_ID,
  grantAccess,
  openLoginFromFirstRun,
  startLoginFlowInWebView,
  submitCredentials,
} from "../../src/page-objects/nextcloud/login.page.js";
import {
  confirmUpload,
  dismissPermissionDialogs,
  openDownloadFolderInPicker,
  openUploadFilesFromFab,
  pickFileInFolder,
  scrollToTop,
  UPLOAD_CONFIRM_ID,
} from "../../src/page-objects/nextcloud/nc-offline-files.page.js";
import { APPIUM, NEXTCLOUD_APP, NEXTCLOUD_ORIGIN_FROM_RUNNER, sessionCapabilities } from "../../wdio.conf.js";

/**
 * Lane 1 mid-transfer drop (P3-NC-OFF-001 and 002). A 250,000,000-byte file is uploaded through the app's own local
 * browser, so the app takes its chunked path (chunks of 104,857,600 bytes, from the server's chunked_upload maximum). The
 * radio is cut while chunk 2 is in flight, held for 25 s, and restored. The verdict is read from the server: one intact
 * object with the right SHA-256, one filecache row, the transfer directory gone, and no zero-length remnant. The app's
 * own chunk log supplies the chunk results. Waits are measured in probe round 12 (chunk 1 about 22 s, chunk 2 about 22 s,
 * resume about 3 s after the restore).
 */

const repoRoot = process.cwd();
const artifactsDir = join(repoRoot, "artifacts", "lane1-nc-offline-sync");
const ev = new Evidence(join(artifactsDir, "drop"));
const RUN_ID = process.env["GITHUB_RUN_ID"] ?? "local";

const SIZE = 250_000_000;
const CHUNK = 104_857_600;
const EXPECTED = expectedChunkSizes(SIZE, CHUNK);
const hex = randomBytes(4).toString("hex");
const name = `lane1-drop-${hex}`;
const DEVICE = `/sdcard/Download/${name}`;
const LOCAL = join(repoRoot, ".cache", name);

const secrets = readHarnessSecrets(repoRoot);
const owner: NamedSecret = { name: "OWNER_PASSWORD", value: secrets.ownerPassword };
const db: NamedSecret = { name: "DB_PASSWORD", value: secrets.dbPassword };
const auth = basicAuthorization(OWNER_USER, secrets.ownerPassword);
const origin = NEXTCLOUD_ORIGIN_FROM_RUNNER;
const filesBase = ownerFilesBase(origin);
const pool = openReadOnlyPool(secrets.dbPassword);
const proofs: Record<string, unknown> = {};
const verdicts: Lane1Verdict[] = [];
let dropPassed = false;

let driver: Browser | undefined;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** A WebDriver call every few seconds keeps the session alive (newCommandTimeout is 180 s). */
async function keepAlive(): Promise<void> {
  if (driver === undefined) return;
  await driver.getPageSource().catch(() => undefined);
}

async function pollUntil(check: () => Promise<boolean>, timeoutMs: number, intervalMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await check()) return true;
    if (Date.now() >= deadline) return false;
    await keepAlive();
    await sleep(intervalMs);
  }
}

function chunkWrittenOk(logcat: string, index: number, size: number): boolean {
  return chunkResultsFromLogcat(logcat).some((r) => r.chunkId === index && r.size === size && r.httpStatus === 201);
}

function listRootNames(xml: string): string[] {
  return [...xml.matchAll(/<d:href>([^<]+)<\/d:href>/g)]
    .map(
      (m) =>
        decodeURIComponent(m[1] ?? "")
          .replace(/\/+$/, "")
          .split("/")
          .pop() ?? "",
    )
    .filter((n) => n !== "");
}

void describe("lane 1 mid-transfer drop", { concurrency: false }, () => {
  before(() => {
    mkdirSync(join(artifactsDir, "drop"), { recursive: true });
    mkdirSync(join(repoRoot, ".cache"), { recursive: true });
    const bytes = randomBytes(SIZE);
    writeFileSync(LOCAL, bytes);
    proofs["sha256"] = createHash("sha256").update(bytes).digest("hex");
    ev.log(`runner file ${String(SIZE)} bytes (not committed, not in artifacts)`);
  });

  void it("the server reports the chunked-upload maximum that the chunk sizes depend on", async () => {
    const r = await fetch(`${origin}/ocs/v2.php/cloud/capabilities?format=json`, {
      headers: { Authorization: auth, "OCS-APIRequest": "true" },
    });
    const body = (await r.json()) as {
      ocs?: { data?: { capabilities?: { files?: { chunked_upload?: { max_size?: number } } } } };
    };
    const max = body.ocs?.data?.capabilities?.files?.chunked_upload?.max_size;
    proofs["serverChunkedMax"] = max ?? null;
    assert.equal(max, CHUNK, "the server must report the 104857600-byte maximum the chunk sizes depend on");
  });

  void it("the 250,000,000-byte file reaches device storage with its size confirmed", async () => {
    const push = await adb(["push", LOCAL, DEVICE], 300_000).then(
      () => "ok",
      () => "failed",
    );
    assert.equal(push, "ok", "adb push must succeed");
    const size = (await shell(`stat -c %s ${DEVICE}`)).trim();
    assert.equal(size, String(SIZE), "the device copy must be the full size");
    await shell("appops set com.nextcloud.client MANAGE_EXTERNAL_STORAGE allow");
  });

  void it("the account is connected: the Lane 0 login if first-run, else the connected account from the setup proofs", async () => {
    await pushRawGetRequest(repoRoot, "10.0.2.2:8080", "/status.php");
    // pm clear does not remove the Android system account, so a second spec on the same emulator finds the account
    // already connected. The setup proofs run first in their own process and do the login (CI run 46236099316).
    await shell("appops set com.nextcloud.client MANAGE_EXTERNAL_STORAGE allow");
    driver = await remote({
      hostname: APPIUM.hostname,
      port: APPIUM.port,
      path: APPIUM.path,
      logLevel: "warn",
      capabilities: sessionCapabilities(NEXTCLOUD_APP),
    });
    await dismissPermissionDialogs(driver, ev);
    const firstRun = (await driver.getPageSource()).includes(LOGIN_BUTTON_RESOURCE_ID);
    proofs["loginReused"] = !firstRun;
    if (firstRun) {
      await openLoginFromFirstRun(driver, ev);
      await enterServerAddress(driver, ev, "http://10.0.2.2:8080");
      await startLoginFlowInWebView(driver, ev);
      await submitCredentials(driver, ev, OWNER_USER, secrets.ownerPassword);
      await grantAccess(driver, ev);
      await assertConnected(driver, ev);
    }
    await shell("am start -n com.nextcloud.client/com.nmc.android.ui.LauncherActivity");
    await sleep(6000);
    await dismissPermissionDialogs(driver, ev);
    const allFiles = await driver.$('android=new UiSelector().resourceId("com.nextcloud.client:id/nav_all_files")');
    if (await allFiles.isExisting()) await allFiles.click();
    await sleep(2000);
    await scrollToTop();
  });

  void it("the upload starts from the FAB, Upload files, and the Download picker", async () => {
    assert.ok(driver !== undefined, "the session must be open");
    // The reused session may be on another tab or a scrolled list; the FAB only shows on All files at the top.
    const deadline = Date.now() + 30_000;
    let fabOn = false;
    while (Date.now() < deadline && !fabOn) {
      // The notification prompt re-appears after the reused session restarts the app (run 46238307943): clear it here.
      await dismissPermissionDialogs(driver, ev);
      const allFiles = await driver.$('android=new UiSelector().resourceId("com.nextcloud.client:id/nav_all_files")');
      if (await allFiles.isExisting()) await allFiles.click();
      await scrollToTop();
      fabOn = await (
        await driver.$('android=new UiSelector().resourceId("com.nextcloud.client:id/fab_main")')
      ).isExisting();
      if (!fabOn) await sleep(2000);
    }
    if (!fabOn) {
      await ev.capture("no-fab", await driver.getPageSource());
      assert.fail("the FAB was not on screen within 30 s (screen saved as drop/ no-fab evidence)");
    }
    await openUploadFilesFromFab(driver, ev);
    await sleep(2500);
    await openDownloadFolderInPicker(driver, ev);
    await pickFileInFolder(driver, ev, name);
    const confirm = await driver.$(`android=new UiSelector().resourceId("${UPLOAD_CONFIRM_ID}")`);
    assert.equal(await confirm.isExisting(), true, "the upload button must be on screen before the tap");
    await confirmUpload(driver, ev);
    proofs["uploadStarted"] = true;
  });

  void it("the cut: radio off while chunk 2 is in flight (chunk 1 done), held 25 s, restored", async () => {
    const started = await pollUntil(
      async () => {
        const log = await readLogcat();
        return transferIdFromLogcat(log, OWNER_USER) !== undefined;
      },
      120_000,
      1000,
    );
    assert.equal(started, true, "the app must start a chunked transfer (MKCOL in the logcat) within 120 s");
    const inFlight = await pollUntil(
      async () => {
        const log = await readLogcat();
        return chunkWrittenOk(log, 1, EXPECTED[0] ?? 0) && !chunkWrittenOk(log, 2, EXPECTED[1] ?? 0);
      },
      180_000,
      1000,
    );
    assert.equal(inFlight, true, "chunk 1 must be written and chunk 2 still in flight within 180 s");
    try {
      await setAirplaneMode(true);
      assert.equal(await airplaneModeOn(), true, "airplane mode must read on after the cut");
      await sleep(25_000);
      await keepAlive();
      proofs["getWhileCut"] = (await rawGetFromEmulator()).ok;
      assert.equal(proofs["getWhileCut"], false, "the emulator must not reach the server during the cut");
    } finally {
      await setAirplaneMode(false);
    }
    assert.equal(await airplaneModeOn(), false, "airplane mode must read off after the restore");
    proofs["restoredAt"] = new Date().toISOString();
  });

  void it("the resume: the app finishes the same transfer after the restore, with every chunk written in order", async () => {
    const finished = await pollUntil(async () => uploadFinishedOk(await readLogcat(), name), 240_000, 2000);
    assert.equal(finished, true, "the app must report the upload finished with HTTP 201 within 240 s of the restore");
    const log = await readLogcat();
    const results = chunkResultsFromLogcat(log);
    proofs["chunkResults"] = results.map((r) => [r.chunkId, r.size, r.httpStatus]);
    assert.equal(
      chunksCompleteInOrder(results, EXPECTED),
      true,
      "every expected chunk must report 201 with its size, in order",
    );
    proofs["transferId"] = transferIdFromLogcat(log, OWNER_USER) ?? null;
  });

  void it("oracle: one intact object (SHA-256), one row, the transfer directory gone, no 0-byte remnant", async () => {
    const got = await get(davUrl(filesBase, name), auth);
    assert.equal(got.status, 200, "the uploaded object must answer 200");
    assert.equal(got.body.length, SIZE, "the object must have the full size");
    const sha = createHash("sha256").update(Buffer.from(got.body)).digest("hex");
    assert.equal(sha, proofs["sha256"], "the object's SHA-256 must match the runner's file");
    assert.equal(await filecacheRowCount(pool, `files/${name}`), 1, "exactly one filecache row must exist at the path");
    const id = proofs["transferId"];
    if (typeof id === "string") {
      const dir = await propfindDepth1(`${origin}/remote.php/dav/uploads/${OWNER_USER}/${id}/`, auth);
      assert.equal(dir.status, 404, "the transfer directory must be gone after the MOVE");
    }
    const root = await propfindDepth1(`${filesBase}/`, auth);
    const names = listRootNames(Buffer.from(root.body).toString("utf8")).filter((n) => n.includes(hex));
    assert.deepEqual(names, [name], "only the intact object may remain under this run's name");
    dropPassed = true;
  });

  void it("teardown: the object is deleted, answers 404, and leaves no filecache row", async () => {
    const del = await remove(davUrl(filesBase, name), auth);
    assert.ok(del.status === 204 || del.status === 200, `DELETE must succeed, got ${String(del.status)}`);
    assert.equal((await get(davUrl(filesBase, name), auth)).status, 404);
    assert.equal(await filecacheRowCount(pool, `files/${name}`), 0);
    await shell(`rm -f ${DEVICE}`);
    if (driver !== undefined) {
      await driver.deleteSession();
      driver = undefined;
    }
  });

  after(async () => {
    if (driver !== undefined) await driver.deleteSession().catch(() => undefined);
    try {
      unlinkSync(LOCAL);
    } catch {
      /* the runner copy is removed once; a missing file is already clean */
    }
    // Leak check: the radio is on, and the emulator reaches the server.
    const airplaneOn = await airplaneModeOn();
    const reachesServer = (await rawGetFromEmulator()).ok;
    proofs["leakCheck"] = { airplaneOn, reachesServer };
    // The sweep: no lane1- entry for this run may survive.
    const root = await propfindDepth1(`${filesBase}/`, auth);
    const survivors = laneFoldersToSweep(listRootNames(Buffer.from(root.body).toString("utf8"))).filter((n) =>
      n.includes(hex),
    );
    proofs["sweepSurvivors"] = survivors;

    // Verdicts: OFF-001 and OFF-002 are decided by this spec; the rest are DEFERRED with the probe evidence.
    if (dropPassed) {
      verdicts.push(passVerdict("P3-NC-OFF-001", `CI run ${RUN_ID}: drop/ oracle (SHA-256, one row, no remnant)`));
      verdicts.push(passVerdict("P3-NC-OFF-002", `CI run ${RUN_ID}: drop/ chunk results 201 in order, one object`));
    } else {
      // The run failed before the oracle: the file still needs every case once, and the failure is the job's red result.
      const failed = `CI run ${RUN_ID}: drop did not reach the oracle; see the failing assertion in specs.log and drop/`;
      verdicts.push(deferredVerdict("P3-NC-OFF-001", "mid-transfer drop not passed in this CI run", failed));
      verdicts.push(deferredVerdict("P3-NC-OFF-002", "chunked resume not passed in this CI run", failed));
    }
    const probe = "probe runs 46228373586 (chunk threshold), 46230187883 (cut, resume, round 12)";
    verdicts.push(
      deferredVerdict("P3-NC-OFF-003", "throttled link not measured; gsm shaping inconclusive in probe round 1", probe),
    );
    verdicts.push(
      deferredVerdict(
        "P3-NC-OFF-004",
        "offline rename not reached; queued behaviour not observed (probe rounds 11 to 15)",
        "probe runs 46229551505, 46231733497, 46232390396",
      ),
    );
    verdicts.push(
      deferredVerdict(
        "P3-NC-OFF-005",
        "503/500 proxy built and unit-tested; not exercised on the emulator (no probe runs left)",
        "src/fixtures/nc-offline-fault-proxy.ts, probe round 12",
      ),
    );
    verdicts.push(
      deferredVerdict(
        "P3-NC-OFF-006",
        "deep idle reproduced 8 of 8; resume from idle not isolated (round 12 ended idle before the restore)",
        "probe run 46230187883",
      ),
    );
    verdicts.push(
      deferredVerdict(
        "P3-NC-OFF-007",
        "keep-offline Sync menu item present; no server-side outcome observed",
        "probe runs 46231733497, 46232390396",
      ),
    );
    verdicts.push(
      deferredVerdict(
        "P3-NC-OFF-008",
        "server delete with a queued offline rename not reached",
        "probe runs 46229551505, 46231733497, 46232390396",
      ),
    );
    writeFileSync(join(artifactsDir, "verdicts.json"), verdictsJson(verdicts), "utf8");
    writeFileSync(join(artifactsDir, "drop-proofs.json"), JSON.stringify(proofs, null, 2), "utf8");
    await pool.end();

    // Fail closed: scan the artifacts for the credential values before upload.
    const hits = scanArtifacts(artifactsDir);
    assert.deepEqual(hits, [], `credential variables found in artifacts: ${hits.join(", ")}`);
    assert.equal(airplaneOn, false, "airplane mode must be off after the drop");
    assert.equal(reachesServer, true, "the emulator must reach the server after the drop");
    assert.deepEqual(survivors, [], `lane1 entries survived the sweep: ${survivors.join(", ")}`);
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
