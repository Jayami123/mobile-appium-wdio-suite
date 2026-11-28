import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { remote, type Browser } from "webdriverio";
import { Evidence } from "../../src/fixtures/evidence.js";
import { readHarnessSecrets } from "../../src/fixtures/harness-secrets.js";
import { dumpLogcat } from "../../src/oracles/adb.js";
import { findSecretNames, type NamedSecret } from "../../src/oracles/secret-scan.js";
import {
  JOPLIN_APP,
  NEXTCLOUD_APP,
  NEXTCLOUD_ORIGIN_FROM_RUNNER,
  APPIUM,
  sessionCapabilities,
} from "../../wdio.conf.js";
import {
  assertConnected,
  enterServerAddress,
  grantAccess,
  openLoginFromFirstRun,
  startLoginFlowInWebView,
  submitCredentials,
} from "../../src/page-objects/nextcloud/login.page.js";
import {
  fillWebDavSettings,
  JOPLIN_WEBDAV_URL_FROM_EMULATOR,
  saveAndVerify,
  selectWebDav,
} from "../../src/page-objects/joplin/webdav-settings.page.js";
import { filecacheRowCount, openReadOnlyPool } from "../../src/oracles/postgres.js";
import {
  davUrl,
  basicAuthorization,
  get,
  mkcol,
  newSmokeFolderName,
  ownerFilesBase,
  propfindDepth1,
  put,
  remove,
  sha256Hex,
  OWNER_USER,
} from "../../src/oracles/webdav.js";

/**
 * Lane 0 foundation smoke. Runs on the emulator job only (scripts/ci/run-smoke.sh). Five ordered checks, no retries:
 * 1. Nextcloud is reachable and a WebDAV round trip matches SHA-256, with a Postgres row check.
 * 2. Nextcloud login through Login Flow v2 over cleartext http://10.0.2.2:8080.
 * 3. Joplin launches and the WebDAV sync target is saved on the settings screen.
 * 4. The logcat does not contain the test credentials.
 * 5. Teardown leaves no folder and no filecache row behind.
 * Failures keep their page source and screenshot in artifacts/. Credentials are read in-process and never printed.
 */

const repoRoot = process.cwd();
const artifactsDir = join(repoRoot, "artifacts", "lane0");
const ev = new Evidence(join(artifactsDir, "smoke"));
const timings: Record<string, number> = {};

const secrets = readHarnessSecrets(repoRoot);
const owner: NamedSecret = { name: "OWNER_PASSWORD", value: secrets.ownerPassword };
const db: NamedSecret = { name: "DB_PASSWORD", value: secrets.dbPassword };
const auth = basicAuthorization(OWNER_USER, secrets.ownerPassword);
const filesBase = ownerFilesBase(NEXTCLOUD_ORIGIN_FROM_RUNNER);
const folder = newSmokeFolderName();
const fileName = "lane0-probe.bin";
const relFile = `${folder}/${fileName}`;
const pool = openReadOnlyPool(secrets.dbPassword);

let driver: Browser | undefined;

async function timed<T>(label: string, body: () => Promise<T>): Promise<T> {
  const start = Date.now();
  try {
    return await body();
  } finally {
    timings[label] = Date.now() - start;
  }
}

async function openSession(app: { appPackage: string; appActivity: string }): Promise<Browser> {
  return remote({
    hostname: APPIUM.hostname,
    port: APPIUM.port,
    path: APPIUM.path,
    logLevel: "warn",
    capabilities: sessionCapabilities(app),
  });
}

async function closeSession(): Promise<void> {
  if (driver !== undefined) {
    await driver.deleteSession();
    driver = undefined;
  }
}

/** On failure, keep the page source and a screenshot for the failing step. Then rethrow; no retry. */
async function withFailureEvidence<T>(label: string, body: () => Promise<T>): Promise<T> {
  try {
    return await body();
  } catch (error) {
    if (driver !== undefined) {
      try {
        await ev.capture(`failure-${label}`, await driver.getPageSource());
      } catch {
        ev.log(`failure-${label}: page source unavailable`);
      }
    }
    throw error;
  }
}

void describe("lane 0 foundation smoke", { concurrency: false }, () => {
  before(() => {
    ev.log(`smoke folder ${folder} (isolated, removed by test 5)`);
  });

  void it("1. Nextcloud reachable; WebDAV round trip matches SHA-256; filecache row exists", async () => {
    await withFailureEvidence("webdav", () =>
      timed("webdav-round-trip", async () => {
        const status = await fetch(`${NEXTCLOUD_ORIGIN_FROM_RUNNER}/status.php`);
        assert.equal(status.status, 200, "status.php must answer 200");
        const body = (await status.json()) as { installed?: boolean };
        assert.equal(body.installed, true, "Nextcloud must report installed");

        const made = await mkcol(davUrl(filesBase, folder), auth);
        assert.equal(made.status, 201, "MKCOL of the isolated folder must return 201");

        const bytes = randomBytes(64 * 1024);
        const written = await put(davUrl(filesBase, relFile), auth, bytes);
        assert.ok(written.status === 201 || written.status === 204, `PUT must succeed, got ${String(written.status)}`);

        const read = await get(davUrl(filesBase, relFile), auth);
        assert.equal(read.status, 200);
        assert.equal(sha256Hex(read.body), sha256Hex(bytes), "SHA-256 must match after the round trip");

        const rows = await filecacheRowCount(pool, `files/${relFile}`);
        assert.equal(rows, 1, "exactly one filecache row must exist for the uploaded file");
        ev.log(`webdav round trip ok: ${String(bytes.length)} bytes, sha256 match, 1 filecache row`);
      }),
    );
  });

  void it("2. Nextcloud Login Flow v2 over cleartext http://10.0.2.2:8080", async () => {
    await withFailureEvidence("nextcloud-login", () =>
      timed("nextcloud-login", async () => {
        driver = await openSession(NEXTCLOUD_APP);
        await openLoginFromFirstRun(driver, ev);
        await enterServerAddress(driver, ev, "http://10.0.2.2:8080");
        await startLoginFlowInWebView(driver, ev);
        await submitCredentials(driver, ev, OWNER_USER, secrets.ownerPassword);
        await grantAccess(driver, ev);
        await assertConnected(driver, ev);
        await closeSession();
      }),
    );
  });

  void it("3. Joplin launches and the WebDAV sync target is saved", async () => {
    await withFailureEvidence("joplin-webdav", () =>
      timed("joplin-webdav-settings", async () => {
        driver = await openSession(JOPLIN_APP);
        await selectWebDav(driver, ev);
        await fillWebDavSettings(driver, ev, JOPLIN_WEBDAV_URL_FROM_EMULATOR, OWNER_USER, secrets.ownerPassword);
        await saveAndVerify(driver, ev, JOPLIN_WEBDAV_URL_FROM_EMULATOR, OWNER_USER);
        await closeSession();
      }),
    );
  });

  void it("4. Logcat does not contain the test credentials", async () => {
    const log = await dumpLogcat();
    const hits = findSecretNames(new Uint8Array(log), [owner, db]);
    const redacted = log
      .toString("utf8")
      .split("\n")
      .filter((line) => !/password|token|secret|authorization/i.test(line))
      .join("\n");
    writeFileSync(join(artifactsDir, "logcat-redacted.txt"), redacted, "utf8");
    assert.deepEqual(hits, [], `credential variables found in logcat: ${hits.join(", ")}`);
  });

  void it("5. Teardown leaves no folder and no filecache row", async () => {
    await withFailureEvidence("teardown", () =>
      timed("teardown", async () => {
        const deleted = await remove(davUrl(filesBase, folder), auth);
        assert.ok(
          deleted.status === 204 || deleted.status === 200,
          `DELETE must succeed, got ${String(deleted.status)}`,
        );
        const listing = await propfindDepth1(davUrl(filesBase, folder), auth);
        assert.equal(listing.status, 404, "the isolated folder must be gone");
        assert.equal(await filecacheRowCount(pool, `files/${relFile}`), 0, "no filecache row may remain");
      }),
    );
  });

  after(async () => {
    await closeSession().catch(() => undefined);
    await pool.end();
    mkdirSync(artifactsDir, { recursive: true });
    writeFileSync(join(artifactsDir, "timings.json"), JSON.stringify(timings, null, 2), "utf8");
    // Fail closed: scan every artifact before anything is uploaded.
    const hits = scanArtifacts(artifactsDir, [owner, db]);
    assert.deepEqual(hits, [], `credential variables found in artifacts: ${hits.join(", ")}`);
  });
});

function scanArtifacts(dir: string, secretValues: readonly NamedSecret[]): string[] {
  const names = new Set<string>();
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      for (const name of scanArtifacts(path, secretValues)) names.add(name);
    } else {
      for (const name of findSecretNames(new Uint8Array(readFileSync(path)), secretValues))
        names.add(`${entry}:${name}`);
    }
  }
  return [...names];
}
