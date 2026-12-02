import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { remote, type Browser } from "webdriverio";
import { Evidence } from "../../src/fixtures/evidence.js";
import { readHarnessSecrets } from "../../src/fixtures/harness-secrets.js";
import { laneBodyMarker, laneTitle } from "../../src/fixtures/jop-sync-titles.js";
import {
  createNote,
  noteListShowing,
  tapSynchronize,
  ensureMain,
  ensureWebDavTarget,
  waitForNoteList,
  waitIdleDrawer,
} from "../../src/page-objects/joplin/jop-sync-notes.page.js";
import {
  fillWebDavSettings,
  JOPLIN_WEBDAV_URL_FROM_EMULATOR,
  saveAndVerify,
} from "../../src/page-objects/joplin/webdav-settings.page.js";
import {
  distinctIdsWithMarker,
  JopItemError,
  parseJopItem,
  propfindNames,
  type JopItem,
} from "../../src/oracles/jop-sync-items.js";
import {
  basicAuthorization,
  davUrl,
  get,
  ownerFilesBase,
  propfindDepth1,
  remove,
  OWNER_USER,
} from "../../src/oracles/webdav.js";
import { parseSyncLog, syncTerminalState } from "../../src/oracles/jop-sync-logcat.js";
import { dumpLogcat, clearLogcat } from "../../src/oracles/adb.js";
import { APPIUM, JOPLIN_APP, sessionCapabilities } from "../../wdio.conf.js";

/**
 * Lane 4 precondition spec. Not a case: it proves the lane's common path before any case runs. A note is created through
 * the UI, synced, and the server item is read back and parsed. Teardown removes this run's lane items after the app is
 * closed and asserts none remain. Evidence and the probe runs for every step are in docs/evidence/lane4-jop-offline-sync-conflicts.md.
 */

const repoRoot = process.cwd();
const artifactsDir = join(repoRoot, "artifacts", "lane4-jop-offline-sync-conflicts");
const ev = new Evidence(join(artifactsDir, "setup"));
const secrets = readHarnessSecrets(repoRoot);
const auth = basicAuthorization(OWNER_USER, secrets.ownerPassword);
const root = davUrl(ownerFilesBase("http://127.0.0.1:8080"), "Joplin");
const hex = randomBytes(4).toString("hex");
const title = laneTitle("setup", hex);
const marker = laneBodyMarker("setup", hex);

let driver: Browser | undefined;

async function openSession(): Promise<Browser> {
  return remote({
    hostname: APPIUM.hostname,
    port: APPIUM.port,
    path: APPIUM.path,
    logLevel: "warn",
    capabilities: { ...sessionCapabilities(JOPLIN_APP), "appium:newCommandTimeout": 900 },
  });
}

/** Reads every root item (.md) and parses it. A truncated item is retried by the caller; a malformed one fails here. */
async function readItems(): Promise<{ items: JopItem[]; truncated: number }> {
  const listing = await propfindDepth1(root, auth);
  if (listing.status !== 207) throw new Error(`jop-sync: PROPFIND returned ${String(listing.status)}`);
  const names = propfindNames(Buffer.from(listing.body).toString("utf8")).filter((n) => n.endsWith(".md"));
  const items: JopItem[] = [];
  let truncated = 0;
  for (const name of names) {
    const r = await get(davUrl(root, name), auth);
    try {
      items.push(parseJopItem(name, Buffer.from(r.body).toString("utf8")));
    } catch (e) {
      if (e instanceof JopItemError && e.reason === "truncated") {
        truncated += 1;
      } else {
        throw e;
      }
    }
  }
  return { items, truncated };
}

/** Polls the server, with a deadline, until the marker is carried by one distinct note. */
async function awaitMarker(deadlineMs: number): Promise<JopItem[]> {
  const start = Date.now();
  for (;;) {
    const { items } = await readItems();
    if (distinctIdsWithMarker(items, marker) >= 1) return items;
    if (Date.now() - start >= deadlineMs) throw new Error("jop-sync: marker not on the server within the deadline");
    await new Promise((r) => setTimeout(r, 5000));
  }
}

void describe("lane 4 precondition: UI note reaches the WebDAV root", { concurrency: false }, () => {
  before(async () => {
    driver = await openSession();
    await waitForNoteList(driver, ev);
    await ensureWebDavTarget(driver, ev);
    await fillWebDavSettings(driver, ev, JOPLIN_WEBDAV_URL_FROM_EMULATOR, OWNER_USER, secrets.ownerPassword);
    await saveAndVerify(driver, ev, JOPLIN_WEBDAV_URL_FROM_EMULATOR, OWNER_USER);
    await ensureMain(driver, ev);
  });

  void it("creates a note through the UI, syncs, and the server item parses as this note", async () => {
    await createNote(driver as Browser, ev, title, marker);
    await clearLogcat();
    const tapped = await tapSynchronize(driver as Browser, ev);
    const items = await awaitMarker(180_000);
    const log = parseSyncLog((await dumpLogcat()).toString("utf8"));
    const idle = await waitIdleDrawer(driver as Browser, ev, 60_000);
    assert.equal(distinctIdsWithMarker(items, marker), 1, "exactly one note must carry the marker");
    const note = items.find((i) => i.title === title);
    assert.ok(note !== undefined, "the server item must parse with the created title");
    assert.equal(note.kind, "note");
    assert.ok(log.started, "the logcat must show the sync starting");
    assert.notEqual(syncTerminalState(log), "running", "the sync must reach a terminal state");
    await ensureMain(driver as Browser, ev);
    assert.equal(
      await noteListShowing(driver as Browser),
      true,
      "screen leak: the note list must be showing at the end of the spec",
    );
    ev.log(`setup: tapped at ${String(tapped)}, idle after ${String(idle)} ms, terminal ${syncTerminalState(log)}`);
  });

  after(async () => {
    if (driver !== undefined) {
      await ensureMain(driver, ev).catch(() => undefined);
      await driver.deleteSession().catch(() => undefined);
    }
    // Teardown sweep: after the app is closed, remove this lane's items from the root and assert none remain.
    const { items } = await readItems();
    for (const item of items.filter((i) => i.title.startsWith("l4-"))) {
      await remove(davUrl(root, `${item.id}.md`), auth);
    }
    const left = await readItems();
    assert.equal(left.items.filter((i) => i.title.startsWith("l4-")).length, 0, "no lane item may remain on the root");
  });
});
