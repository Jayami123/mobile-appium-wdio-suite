// DEFERRED, not run in CI: the CI step runs only *.spec.js. SYNC-002 has no valid cut-proof in CI runs 3 to 6; see
// docs/evidence/lane4-jop-offline-sync-conflicts.md. It stays compiled and type-checked so it can be revived with evidence.
import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { remote, type Browser } from "webdriverio";
import { Evidence } from "../../src/fixtures/evidence.js";
import { readHarnessSecrets } from "../../src/fixtures/harness-secrets.js";
import { JopSyncFaultProxy } from "../../src/fixtures/jop-sync-proxy.js";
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
import { type IntervalChoice, postRestoreWaitMs } from "../../src/oracles/jop-sync-interval.js";
import {
  basicAuthorization,
  davUrl,
  get,
  ownerFilesBase,
  propfindDepth1,
  OWNER_USER,
} from "../../src/oracles/webdav.js";
import {
  createNote,
  ensureMain,
  ensureWebDavTarget,
  readSyncInterval,
  noteListShowing,
  openSyncStatus,
  tapSynchronize,
  waitForNoteList,
} from "../../src/page-objects/joplin/jop-sync-notes.page.js";
import { fillWebDavSettings, saveAndVerify } from "../../src/page-objects/joplin/webdav-settings.page.js";
import { APPIUM, JOPLIN_APP, sessionCapabilities } from "../../wdio.conf.js";

/**
 * SYNC-002: a mid-sync network drop, then restore. Probe rounds 3 to 6 and 9 observed the drop in several ways: a
 * "Network request failed" line about 21 to 22 s after the cut (rounds 3 and 4), a silent stall that finished after restore
 * (round 5, and the 1.0 s cut of round 6), and a 60 s timeout during the cut with the note on the server 6.6 s after restore
 * (round 9). CI run 46669298485 showed a fresh sync target at the cut; run 46673604089 showed the cut landing 0.3 s after the
 * note's PUT had completed, so that pass did not test the interruption.
 *
 * The cut is now triggered by the upload itself. The proxy holds the note's first PUT (no forward, no response). The link is
 * cut while that request is held, so the upload cannot have completed. A proof file records the hold and the cut, and the
 * spec asserts that no note upload completed between the arm and the cut. The SYNC-002 assertions are unchanged. The wait after
 * restore is the Synchronization interval (5 minutes, read from the screen, never changed) plus a 120 s margin: 420 s. Run 5's
 * interval evidence is in src/oracles/jop-sync-interval.ts. The warm-up sync is a precondition ("precondition:" messages). Evidence is written on every run.
 */

const repoRoot = process.cwd();
const artifactsDir = join(repoRoot, "artifacts", "lane4-jop-offline-sync-conflicts");
const specDir = join(artifactsDir, "cut-restore");
const ev = new Evidence(specDir);
const fragmentsDir = join(artifactsDir, "fragments");
const secrets = readHarnessSecrets(repoRoot);
const auth = basicAuthorization(OWNER_USER, secrets.ownerPassword);
const root = davUrl(ownerFilesBase("http://127.0.0.1:8080"), "Joplin");
const PROXY_PORT = 18080;
const PROXY_TARGET = `http://10.0.2.2:${String(PROXY_PORT)}/remote.php/dav/files/qa-owner/Joplin`;
const hex = randomBytes(4).toString("hex");
const title = laneTitle("sync2", hex);
const marker = laneBodyMarker("sync2", hex);
const runRef = process.env.GITHUB_RUN_ID ?? "local-run";
const WARMUP_DEADLINE_MS = 180_000;
const HOLD_DEADLINE_MS = 60_000;

const proxy = new JopSyncFaultProxy(8080);
const timeline: Record<string, string> = {};
let driver: Browser | undefined;
let interval: IntervalChoice | undefined;

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const mark = (key: string): void => {
  timeline[key] = new Date().toISOString();
};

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

/**
 * Precondition: one sync with the link up. The sync target is new on a fresh root, so this is the sync that sets it up.
 * Three checks, each failing with the prefix "precondition:".
 */
async function warmUpSyncTarget(d: Browser): Promise<void> {
  await shell(airplaneCommand(false));
  await sleep(4000);
  mark("warmupTap");
  await tapSynchronize(d, ev);
  const start = Date.now();
  let finished = false;
  let networkError = false;
  while (Date.now() - start < WARMUP_DEADLINE_MS) {
    const log = (await dumpLogcat()).toString("utf8");
    finished = /Sync: finished/.test(log);
    networkError = /Network request failed/.test(log);
    if (finished) break;
    await sleep(2000);
  }
  mark("warmupEnd");
  const info = await get(`http://127.0.0.1:${String(PROXY_PORT)}/remote.php/dav/files/qa-owner/Joplin/info.json`, auth);
  ev.log(
    `warm-up: info.json via proxy status=${String(info.status)} finished=${String(finished)} networkError=${String(networkError)}`,
  );
  assert.equal(info.status, 200, "precondition: info.json must return 200 through the proxy after the warm-up sync");
  assert.equal(finished, true, "precondition: the warm-up sync must log Sync: finished");
  assert.equal(networkError, false, "precondition: the warm-up sync must not log Network request failed");
}

/** Waits for the proxy to hold the note's upload, with a bound. Failing here means no note upload reached the proxy. */
async function awaitHeld(): Promise<void> {
  const start = Date.now();
  while (!proxy.isHeld()) {
    if (Date.now() - start >= HOLD_DEADLINE_MS) {
      throw new Error(
        `precondition: cut missed the upload: no note .md PUT reached the proxy within ${String(HOLD_DEADLINE_MS)} ms of the tap`,
      );
    }
    await sleep(250);
  }
}

/** The proxy lines for note .md PUTs that completed (2xx) between the arm and the cut. Must be empty for a valid cut. */
function completedNoteUploadsBeforeCut(armedAt: string, cutStart: string): string[] {
  return proxy
    .lines()
    .filter(
      (l) =>
        l.method === "PUT" &&
        /\.md$/.test(l.path) &&
        /^upstream 2/.test(l.outcome) &&
        l.at >= armedAt &&
        l.at < cutStart,
    )
    .map((l) => `${l.at} ${l.method} ${l.path} ${l.outcome}`);
}

function writeOutcome(verdict: "pass" | "fail", evidence: string): void {
  mkdirSync(specDir, { recursive: true });
  writeFileSync(join(specDir, "outcome.json"), `${JSON.stringify({ verdict, evidence }, null, 2)}\n`, "utf8");
}

/** Saves a page dump and a screenshot without letting an evidence failure mask the assertion that matters. */
async function captureSafe(label: string, d: Browser): Promise<void> {
  try {
    await ev.capture(label, await d.getPageSource());
  } catch (e) {
    ev.log(`capture ${label} failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * Writes the evidence files for this run, then returns the app to the note list (bounded). Runs in a finally block, so it
 * is written on every outcome.
 */
async function writeEvidence(d: Browser): Promise<void> {
  try {
    await openSyncStatus(d, ev);
    mark("statusScreen");
  } catch (e) {
    timeline.statusScreenError = e instanceof Error ? e.message : String(e);
  }
  const lines = (await dumpLogcat()).toString("utf8").split("\n");
  const scrubbed = lines.filter((l) => !/password|token|secret|authorization/i.test(l));
  writeFileSync(join(specDir, "logcat-full.txt"), scrubbed.join("\n"), "utf8");
  writeFileSync(
    join(specDir, "sync-log-excerpt.txt"),
    scrubbed.filter((l) => /Sync|Synchroniz|Network request|scheduled sync|Revision|Cancel/.test(l)).join("\n"),
    "utf8",
  );
  writeFileSync(
    join(specDir, "proxy-requests.txt"),
    `${proxy
      .lines()
      .map((l) => `${l.at} ${l.method} ${l.path} ${l.outcome}`)
      .join("\n")}\n`,
    "utf8",
  );
  try {
    await ensureMain(d, ev);
    mark("backToNoteList");
  } catch (e) {
    timeline.backToNoteListError = e instanceof Error ? e.message : String(e);
  }
  timeline.logcatLines = String(scrubbed.length);
  writeFileSync(join(specDir, "timeline.json"), `${JSON.stringify(timeline, null, 2)}\n`, "utf8");
}

void describe("SYNC-002 mid-sync network drop, then restore", { concurrency: false }, () => {
  before(async () => {
    await proxy.start(PROXY_PORT);
    driver = await openSession();
    await waitForNoteList(driver, ev);
    await ensureWebDavTarget(driver, ev);
    interval = await readSyncInterval(driver, ev);
    await fillWebDavSettings(driver, ev, PROXY_TARGET, OWNER_USER, secrets.ownerPassword);
    await saveAndVerify(driver, ev, PROXY_TARGET, OWNER_USER);
    await ensureMain(driver, ev);
  });

  void it("a note queued offline survives a cut during its upload: exactly one note on the server after restore, still on the device", async () => {
    const d = driver as Browser;
    await clearLogcat();
    mark("specStart");
    await warmUpSyncTarget(d);
    try {
      // The note is created with the link down, so it can only reach the server through the sync under test.
      await shell(airplaneCommand(true));
      await sleep(2000);
      await createNote(d, ev, title, marker);
      assert.equal(await awaitNote(0), 0, "the offline note must not be on the server before the sync");

      // Arm the hold on this note's upload (matched by its title line), then bring the link up and sync.
      await shell(airplaneCommand(false));
      await sleep(4000);
      proxy.armHoldFirstMdPut(title);
      mark("armed");
      mark("tap");
      await tapSynchronize(d, ev);
      mark("tapped");

      // The cut is triggered by the held upload, not by a timer.
      await awaitHeld();
      mark("held");
      mark("cutStart");
      await shell(airplaneCommand(true));
      proxy.dropHeld();
      mark("dropped");
      ev.log(`cut: airplane mode enabled while the note upload is held (${String(proxy.heldPath())})`);
      await sleep(30000);
    } finally {
      await shell(airplaneCommand(false));
      mark("restore");
      ev.log("restore: airplane mode disabled");
      await captureSafe("after-restore", d);
    }

    const armedAt = timeline.armed ?? "";
    const cutStart = timeline.cutStart ?? "";
    const completed = completedNoteUploadsBeforeCut(armedAt, cutStart);
    const proof = {
      held: proxy.isHeld() || (proxy.heldAt() ?? "") !== "",
      heldAt: proxy.heldAt() ?? null,
      heldPath: proxy.heldPath() ?? null,
      armedAt,
      cutStart,
      restore: timeline.restore ?? null,
      droppedAt: timeline.dropped ?? null,
      firstMdPutCompletedBeforeCut: completed.length > 0,
      completedLines: completed,
    };
    writeFileSync(join(specDir, "cut-proof.json"), `${JSON.stringify(proof, null, 2)}\n`, "utf8");

    if (interval === undefined) {
      throw new Error("precondition: the sync interval was not set in before");
    }

    const waitMs = postRestoreWaitMs(interval);

    writeFileSync(join(specDir, "sync-interval.json"), `${JSON.stringify({ ...interval, waitMs }, null, 2)}\n`, "utf8");

    const copies = await awaitNote(waitMs);
    mark("waitEnd");
    await captureSafe("wait-end", d);

    let leak: boolean;
    try {
      assert.equal(proof.held, true, "precondition: cut missed the upload: the note upload was never held");
      assert.equal(
        completed.length,
        0,
        `precondition: cut missed the upload: a note .md PUT completed before the cut (${completed.join(" | ")})`,
      );
      assert.ok(
        (proxy.heldAt() ?? "") < cutStart,
        "precondition: cut missed the upload: the hold must be recorded before the cut",
      );

      const items = await readItems();
      const onServer = notesOnly(items).filter((i) => i.title === title || i.body.includes(marker));
      assert.equal(copies, 1, "exactly one note item must carry the marker after the restore");
      assert.equal(onServer.length, 1, "no duplicate or missing note item for this run");
      assert.equal((await d.getPageSource()).includes(title), true, "the note must still be on the device");
      ev.log(`cut-restore: note items with marker = ${String(copies)}`);
      writeOutcome(
        "pass",
        `GitHub run ${runRef}: cut hit the held note upload; one note item with the marker on the server after restore; note on device`,
      );
    } catch (e) {
      writeOutcome("fail", `GitHub run ${runRef}: ${e instanceof Error ? e.message : String(e)}`);
      throw e;
    } finally {
      await writeEvidence(d);
      leak = !(await noteListShowing(d));
    }
    if (leak) {
      writeOutcome("fail", `GitHub run ${runRef}: screen leak: the note list is not showing at the end of the spec`);
      throw new Error("screen leak: the note list is not showing at the end of the spec");
    }
  });

  after(async () => {
    if (driver !== undefined) {
      await ensureMain(driver, ev).catch(() => undefined);
      await driver.deleteSession().catch(() => undefined);
    }
    await proxy.stop();
    const file = join(specDir, "outcome.json");
    const outcome = existsSync(file)
      ? (JSON.parse(readFileSync(file, "utf8")) as { verdict: "pass" | "fail"; evidence: string })
      : { verdict: "fail" as const, evidence: `GitHub run ${runRef}: the case did not reach its assertions` };
    writeFragment(fragmentsDir, { caseId: "P3-JOP-SYNC-002", verdict: outcome.verdict, evidence: outcome.evidence });
  });
});
