import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { remote, type Browser } from "webdriverio";
import { Evidence } from "../../src/fixtures/evidence.js";
import { readHarnessSecrets } from "../../src/fixtures/harness-secrets.js";
import { laneBodyMarker, laneTitle } from "../../src/fixtures/jop-sync-titles.js";
import { writeFragment } from "../../src/oracles/jop-sync-cases.js";
import { clearLogcat, dumpLogcat, shell } from "../../src/oracles/adb.js";
import {
  distinctIdsWithMarker,
  JopItemError,
  notesOnly,
  parseJopItem,
  propfindNames,
  type JopItem,
} from "../../src/oracles/jop-sync-items.js";
import { airplaneCommand } from "../../src/oracles/jop-sync-network.js";
import { parseSyncLog } from "../../src/oracles/jop-sync-logcat.js";
import {
  basicAuthorization,
  davUrl,
  get,
  ownerFilesBase,
  propfindDepth1,
  OWNER_USER,
} from "../../src/oracles/webdav.js";
import { createNote, tapSynchronize } from "../../src/page-objects/joplin/jop-sync-notes.page.js";
import {
  fillWebDavSettings,
  JOPLIN_WEBDAV_URL_FROM_EMULATOR,
  saveAndVerify,
  selectWebDav,
} from "../../src/page-objects/joplin/webdav-settings.page.js";
import { APPIUM, JOPLIN_APP, sessionCapabilities } from "../../wdio.conf.js";

/**
 * SYNC-002: a mid-sync network drop, then restore. Probe rounds 3 to 6 and 9 observed the drop in several ways: a
 * "Network request failed" line about 21 to 22 s after the cut (rounds 3 and 4), a silent stall that finished after
 * restore (round 5, and the 1.0 s cut of round 6), and a 60 s timeout during the cut with the note on the server 6.6 s
 * after restore (round 9). This spec does not assert which of those happens. It asserts what every observation agrees on:
 * the sync reaches a finished state after restore, the note the sync carries is on the server exactly once (counted over
 * note items only, never revisions), and the note is still on the device. The error line is recorded, not asserted.
 */

const repoRoot = process.cwd();
const artifactsDir = join(repoRoot, "artifacts", "lane4-jop-offline-sync-conflicts");
const specDir = join(artifactsDir, "cut-restore");
const ev = new Evidence(specDir);
const fragmentsDir = join(artifactsDir, "fragments");
const secrets = readHarnessSecrets(repoRoot);
const auth = basicAuthorization(OWNER_USER, secrets.ownerPassword);
const root = davUrl(ownerFilesBase("http://127.0.0.1:8080"), "Joplin");
const hex = randomBytes(4).toString("hex");
const title = laneTitle("sync2", hex);
const marker = laneBodyMarker("sync2", hex);
const runRef = process.env.GITHUB_RUN_ID ?? "local-run";

let driver: Browser | undefined;

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function openSession(): Promise<Browser> {
  return remote({
    hostname: APPIUM.hostname,
    port: APPIUM.port,
    path: APPIUM.path,
    logLevel: "warn",
    capabilities: { ...sessionCapabilities(JOPLIN_APP), "appium:newCommandTimeout": 900 },
  });
}

async function readItems(): Promise<JopItem[]> {
  const listing = await propfindDepth1(root, auth);
  if (listing.status !== 207) throw new Error(`jop-sync: PROPFIND returned ${String(listing.status)}`);
  const names = propfindNames(Buffer.from(listing.body).toString("utf8")).filter((n) => n.endsWith(".md"));
  const items: JopItem[] = [];
  for (const name of names) {
    const r = await get(davUrl(root, name), auth);
    try {
      items.push(parseJopItem(name, Buffer.from(r.body).toString("utf8")));
    } catch (e) {
      // A truncated file is still being written; any other parse failure is a real defect and fails the spec.
      if (!(e instanceof JopItemError && e.reason === "truncated")) throw e;
    }
  }
  return items;
}

/** Waits until note items carry the marker, or the deadline passes. Returns the distinct note-id count seen. */
async function awaitNote(deadlineMs: number): Promise<number> {
  const start = Date.now();
  for (;;) {
    const n = distinctIdsWithMarker(await readItems(), marker);
    if (n >= 1) return n;
    if (Date.now() - start >= deadlineMs) return n;
    await sleep(5000);
  }
}

/** Waits for "Sync: finished" in logcat, with a deadline. */
async function awaitFinished(deadlineMs: number): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < deadlineMs) {
    if (parseSyncLog((await dumpLogcat()).toString("utf8")).finished) return true;
    await sleep(2000);
  }
  return false;
}

function writeOutcome(verdict: "pass" | "fail", evidence: string): void {
  mkdirSync(specDir, { recursive: true });
  writeFileSync(join(specDir, "outcome.json"), `${JSON.stringify({ verdict, evidence }, null, 2)}\n`, "utf8");
}

void describe("SYNC-002 mid-sync network drop, then restore", { concurrency: false }, () => {
  before(async () => {
    driver = await openSession();
    await selectWebDav(driver, ev);
    await fillWebDavSettings(driver, ev, JOPLIN_WEBDAV_URL_FROM_EMULATOR, OWNER_USER, secrets.ownerPassword);
    await saveAndVerify(driver, ev, JOPLIN_WEBDAV_URL_FROM_EMULATOR, OWNER_USER);
  });

  void it("a note queued offline survives a cut during its sync: finished after restore, exactly one note, still on the device", async () => {
    const d = driver as Browser;
    try {
      // The note is created with the link down, so it can only reach the server through the sync under test.
      await shell(airplaneCommand(true));
      await sleep(2000);
      await createNote(d, ev, title, marker);
      assert.equal(await awaitNote(0), 0, "the offline note must not be on the server before the sync");

      await shell(airplaneCommand(false));
      await sleep(4000);
      await clearLogcat();
      await tapSynchronize(d, ev);
      await sleep(1000);
      await shell(airplaneCommand(true));
      ev.log("cut: airplane mode enabled 1.0 s after the Synchronize tap");
      await sleep(30000);
    } finally {
      await shell(airplaneCommand(false));
      ev.log("restore: airplane mode disabled");
    }

    try {
      const finished = await awaitFinished(240000);
      assert.equal(finished, true, "the sync must reach a finished state after restore (Sync: finished in logcat)");
      const copies = await awaitNote(180000);
      const items = await readItems();
      const onServer = notesOnly(items).filter((i) => i.title === title || i.body.includes(marker));
      assert.equal(copies, 1, "exactly one note item must carry the marker after the restore");
      assert.equal(onServer.length, 1, "no duplicate or missing note item for this run");
      assert.equal((await d.getPageSource()).includes(title), true, "the note must still be on the device");
      ev.log(`cut-restore: note items with marker = ${String(copies)}, finished = ${String(finished)}`);
      writeOutcome(
        "pass",
        `GitHub run ${runRef}: sync finished after restore; one note item with the marker; note on device`,
      );
    } catch (e) {
      writeOutcome("fail", `GitHub run ${runRef}: ${e instanceof Error ? e.message : String(e)}`);
      throw e;
    }
  });

  after(async () => {
    if (driver !== undefined) await driver.deleteSession().catch(() => undefined);
    const file = join(specDir, "outcome.json");
    const outcome = existsSync(file)
      ? (JSON.parse(readFileSync(file, "utf8")) as { verdict: "pass" | "fail"; evidence: string })
      : { verdict: "fail" as const, evidence: `GitHub run ${runRef}: the case did not reach its assertions` };
    writeFragment(fragmentsDir, { caseId: "P3-JOP-SYNC-002", verdict: outcome.verdict, evidence: outcome.evidence });
  });
});
