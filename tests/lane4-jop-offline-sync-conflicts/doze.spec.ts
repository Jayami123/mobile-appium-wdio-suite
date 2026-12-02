import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { remote, type Browser } from "webdriverio";
import { Evidence } from "../../src/fixtures/evidence.js";
import { readHarnessSecrets } from "../../src/fixtures/harness-secrets.js";
import { laneBodyMarker, laneTitle } from "../../src/fixtures/jop-sync-titles.js";
import { writeFragment } from "../../src/oracles/jop-sync-cases.js";
import { shell } from "../../src/oracles/adb.js";
import {
  distinctIdsWithMarker,
  JopItemError,
  notesOnly,
  parseJopItem,
  propfindNames,
  type JopItem,
} from "../../src/oracles/jop-sync-items.js";
import {
  airplaneCommand,
  DOZE_ENABLE_DEEP,
  DOZE_FORCE_IDLE,
  DOZE_GET_DEEP,
  DOZE_UNFORCE,
  parseDeepState,
} from "../../src/oracles/jop-sync-network.js";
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
  waitForNoteList,
} from "../../src/page-objects/joplin/jop-sync-notes.page.js";
import {
  fillWebDavSettings,
  JOPLIN_WEBDAV_URL_FROM_EMULATOR,
  saveAndVerify,
} from "../../src/page-objects/joplin/webdav-settings.page.js";
import { APPIUM, JOPLIN_APP, sessionCapabilities } from "../../wdio.conf.js";

/**
 * SYNC-009: a note queued while offline lands on the WebDAV root after the device has been held in deep idle and the app
 * relaunched. Probe round 1 (run 46195137450) proved the primitive: `enable deep` then `force-idle` gives IDLE. Probe round
 * 10 (run 46245067051) ran this sequence: the queued note landed on the server 7.36 s after the app was relaunched, with the
 * device in deep idle for 60 s before the relaunch. The 60 s idle window is a bound taken from that run, not a wait for a
 * condition. The relaunch is `am force-stop` then `am start`, which ends the Appium session; the server is polled after it.
 */

const repoRoot = process.cwd();
const artifactsDir = join(repoRoot, "artifacts", "lane4-jop-offline-sync-conflicts");
const specDir = join(artifactsDir, "doze");
const ev = new Evidence(specDir);
const fragmentsDir = join(artifactsDir, "fragments");
const secrets = readHarnessSecrets(repoRoot);
const auth = basicAuthorization(OWNER_USER, secrets.ownerPassword);
const root = davUrl(ownerFilesBase("http://127.0.0.1:8080"), "Joplin");
const hex = randomBytes(4).toString("hex");
const title = laneTitle("sync9", hex);
const marker = laneBodyMarker("sync9", hex);
const runRef = process.env.GITHUB_RUN_ID ?? "local-run";
const IDLE_WINDOW_MS = 60_000;

let driver: Browser | undefined;

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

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
      if (!(e instanceof JopItemError && e.reason === "truncated")) throw e;
    }
  }
  return items;
}

async function awaitNote(deadlineMs: number): Promise<number> {
  const start = Date.now();
  for (;;) {
    const n = distinctIdsWithMarker(await readItems(), marker);
    if (n >= 1) return n;
    if (Date.now() - start >= deadlineMs) return n;
    await sleep(5000);
  }
}

function writeOutcome(verdict: "pass" | "fail", evidence: string): void {
  mkdirSync(specDir, { recursive: true });
  writeFileSync(join(specDir, "outcome.json"), `${JSON.stringify({ verdict, evidence }, null, 2)}\n`, "utf8");
}

async function openSession(): Promise<Browser> {
  return remote({
    hostname: APPIUM.hostname,
    port: APPIUM.port,
    path: APPIUM.path,
    logLevel: "warn",
    capabilities: { ...sessionCapabilities(JOPLIN_APP), "appium:newCommandTimeout": 900 },
  });
}

void describe("SYNC-009 queued note lands after deep idle and relaunch", { concurrency: false }, () => {
  before(async () => {
    driver = await openSession();
    await waitForNoteList(driver, ev);
    await ensureWebDavTarget(driver, ev);
    await fillWebDavSettings(driver, ev, JOPLIN_WEBDAV_URL_FROM_EMULATOR, OWNER_USER, secrets.ownerPassword);
    await saveAndVerify(driver, ev, JOPLIN_WEBDAV_URL_FROM_EMULATOR, OWNER_USER);
    await ensureMain(driver, ev);
  });

  void it("a note created offline reaches the WebDAV root once after the device is held in deep idle and the app relaunched", async () => {
    const d = driver as Browser;
    try {
      await shell(airplaneCommand(true));
      await sleep(2000);
      await createNote(d, ev, title, marker);
      await shell(airplaneCommand(false));
      await sleep(4000);

      await shell(DOZE_ENABLE_DEEP);
      await shell(DOZE_FORCE_IDLE);
      const during = parseDeepState(await shell(DOZE_GET_DEEP));
      assert.equal(during, "IDLE", "the device must be in deep idle after force-idle");
      await sleep(IDLE_WINDOW_MS);
    } finally {
      await shell(DOZE_UNFORCE);
    }

    // Relaunch: the Appium session ends with the app, so it is closed first and the server is polled afterwards.
    await d.deleteSession().catch(() => undefined);
    driver = undefined;
    await shell("am force-stop net.cozic.joplin");
    await sleep(3000);
    await shell("am start -n net.cozic.joplin/net.cozic.joplin.MainActivity");

    const copies = await awaitNote(240000);
    const items = await readItems();
    const onServer = notesOnly(items).filter((i) => i.title === title);
    assert.equal(copies, 1, "exactly one note item must carry the marker after the relaunch");
    assert.equal(onServer.length, 1, "the queued note must be on the server once, under its own title");
    ev.log(`doze: note items with marker after relaunch = ${String(copies)}`);
    const check = await openSession();
    try {
      await waitForNoteList(check, ev);
    } catch (e) {
      throw new Error("screen leak: note list not showing at the end of the spec", { cause: e });
    } finally {
      await check.deleteSession().catch(() => undefined);
    }
    writeOutcome("pass", `GitHub run ${runRef}: queued note on the server once after deep idle and relaunch`);
  });

  after(async () => {
    if (driver !== undefined) {
      await ensureMain(driver, ev).catch(() => undefined);
      await driver.deleteSession().catch(() => undefined);
    }
    const file = join(specDir, "outcome.json");
    const outcome = existsSync(file)
      ? (JSON.parse(readFileSync(file, "utf8")) as { verdict: "pass" | "fail"; evidence: string })
      : { verdict: "fail" as const, evidence: `GitHub run ${runRef}: the case did not reach its assertions` };
    writeFragment(fragmentsDir, { caseId: "P3-JOP-SYNC-009", verdict: outcome.verdict, evidence: outcome.evidence });
  });
});
