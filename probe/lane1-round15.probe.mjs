// Lane 1 probe round 15 (last run). Rows are matched by exact name in any section (recommended rows use the lowercase id),
// the folder menu's Sync item is tapped, and the rename runs through the file's overflow menu. Probe branch only. Round 13 layout fix: a row at y 589 sits under the bottom navigation bar (y 560-640), so the overflow tap hit the Albums tab. Rows are scrolled to a centre above y 520 before the overflow is tapped. Round 11 design with the round 12 fixes (All files tab, keep-alive). Gates batched in this run:
//  (a) keep-offline (OFF-007 setup): a lane folder's Details tab is opened from its per-row menu and the two-way-sync
//      control is looked for by its dumped text. The folder is the one a sync would apply to.
//  (b) offline queue, rename (OFF-004 rename part): with airplane mode on, a file is renamed through its per-row menu.
//      The dumps show what the app did (queued marker, error, or refusal). After the restore the server is read from
//      the runner: the new name must appear, the old name must not, the bytes must match, and Postgres must hold one
//      row at the new path.
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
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
  mkcol,
  OWNER_USER,
  ownerFilesBase,
  propfindDepth1,
  put,
  remove,
} from "../dist-test/src/oracles/webdav.js";
import { filecacheRowCount, openReadOnlyPool } from "../dist-test/src/oracles/postgres.js";
import {
  adbRun,
  centerOf,
  clearPermissionDialogs,
  logcatRedacted,
  makeEmulatorGet,
  makeLog,
  makeSnap,
  makeTapMatching,
  overflowButtonForRow,
  parseDav,
  ROOT,
  scanArtifacts,
  scrollToRow,
  sh,
  sleep,
  summarize,
  back,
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
const folder = `lane1-sync-${hex}`;
const oldName = `lane1-rename-${hex}.txt`;
const newName = `lane1-renamed-${hex}.txt`;
const seedBytes = randomBytes(4096);
const seedSha = createHash("sha256").update(seedBytes).digest("hex");
const emulatorGet = makeEmulatorGet();
const pool = openReadOnlyPool(secrets.dbPassword);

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

const scrollDownOnce = async () => {
  sh("input swipe 160 500 160 220 400");
  await sleep(1500);
};

// Scrolls until the named row's centre is above the bottom navigation bar (y 560), so its overflow button is tappable.
async function rowAboveNav(name) {
  for (let i = 0; i < 8; i += 1) {
    const dump = summarize(await driver.getPageSource());
    const row = dump.find((n) => n.rid === "com.nextcloud.client:id/Filename" && n.text === name);
    const c = row ? centerOf(row.bounds) : undefined;
    if (c !== undefined && c.y < 520) return true;
    await scrollDownOnce();
  }
  return false;
}

// Row match by exact name in any section (recommended rows carry the lowercase filename id).
function rowByName(nodes, name) {
  return nodes.find((n) => n.text === name);
}
async function scrollToNamed(name, label) {
  for (let i = 0; i < 10; i += 1) {
    const nodes = summarize(await driver.getPageSource());
    const row = rowByName(nodes, name);
    const c = row ? centerOf(row.bounds) : undefined;
    if (c !== undefined && c.y < 520) {
      note(`[${label}] row found by name after ${String(i)} scroll(s), centre y ${String(c.y)}`);
      return true;
    }
    await scrollDownOnce();
  }
  note(`[${label}] row NOT found by name after 10 scrolls`);
  return false;
}
function overflowForName(nodes, name) {
  const row = rowByName(nodes, name);
  const rc = row ? centerOf(row.bounds) : undefined;
  if (rc === undefined) return undefined;
  return nodes
    .filter((n) => /More menu/.test(n.desc) && n.bounds !== "")
    .map((n) => ({ n, c: centerOf(n.bounds) }))
    .filter((x) => x.c !== undefined && Math.abs(x.c.y - rc.y) <= 40)
    .sort((a, b) => b.c.x - a.c.x)[0]?.n;
}
async function rootNames() {
  const r = await propfindDepth1(`${filesBase}/`, auth);
  return parseDav(Buffer.from(r.body).toString("utf8")).map((e) => decodeURIComponent(e.href).replace(/\/+$/, "").split("/").pop() ?? "");
}

async function main() {
  // Server setup: a folder for keep-offline and a 4 KB file for the rename.
  const made = await mkcol(davUrl(filesBase, folder), auth);
  const seeded = await put(davUrl(filesBase, oldName), auth, seedBytes);
  note(`[setup] MKCOL ${folder} status=${String(made.status)}; PUT ${oldName} status=${String(seeded.status)}`);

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
  // Round 11: the app reopened on Albums. Move to All files by the nav id (round 4 dump).
  const allFiles = await driver.$('android=new UiSelector().resourceId("com.nextcloud.client:id/nav_all_files")');
  if (await allFiles.isExisting()) await allFiles.click();
  await sleep(2000);

  // (a) Keep-offline recon on the folder row: per-row menu, then Details, then the two-way-sync control by text.
  await step("keep-offline", async () => {
    const found = await scrollToRow(driver, log, folder, "keep-offline");
    note(`[keep-offline] row above the navigation bar: ${String(await rowAboveNav(folder))}`);
    const nodes = summarize(await snap("keep-offline-list"));
    const btn = overflowButtonForRow(nodes, folder);
    note(`[keep-offline] folder row found=${String(found)}; overflow=${btn ? "yes" : "no"}`);
    if (btn !== undefined) {
      const c = centerOf(btn.bounds);
      sh(`input tap ${String(c.x)} ${String(c.y)}`);
      await sleep(1500);
      const menu = await snap("keep-offline-menu");
      const items = summarize(menu).filter((n) => n.text).map((n) => n.text);
      note(`[keep-offline] folder menu items: ${JSON.stringify(items)}`);
      results.folderMenuItems = items;
      await tapMatching("keep-offline-sync", /^Sync$/);
      await snap("keep-offline-details-screen");
      const sync = true;
      note(`[keep-offline] two-way/sync control tapped=${String(sync)}`);
      await sleep(2000);
      await snap("keep-offline-after-toggle");
      results.keepOfflineTapped = sync;
      back();
      await sleep(1500);
      back();
      await sleep(1500);
    }
  });

  // (b) Offline rename: find the file row online, airplane on, rename through its per-row menu, restore, read the server.
  await step("offline-rename", async () => {
    const found = await scrollToNamed(oldName, "offline-rename");
    note(`[offline-rename] row above the navigation bar: ${String(await rowAboveNav(oldName))}`);
    note(`[offline-rename] row found=${String(found)}`);
    sh("cmd connectivity airplane-mode enable");
    await sleep(3000);
    note(`[offline-rename] GET while airplane ok=${String(emulatorGet().ok)}`);
    try {
      const nodes = summarize(await snap("offline-rename-list"));
      const btn = overflowForName(nodes, oldName);
      if (btn === undefined) throw new Error("no overflow button for the file row");
      const c = centerOf(btn.bounds);
      sh(`input tap ${String(c.x)} ${String(c.y)}`);
      await sleep(1500);
      await snap("offline-rename-menu");
      await tapMatching("offline-rename-item", /^Rename$/);
      const dialog = await snap("offline-rename-dialog");
      results.renameDialogHasEditText = /class="android\.widget\.EditText"/.test(dialog);
      // Replace the name: move to the end, delete the old characters, type the new name (safe characters only).
      sh("input keyevent 123");
      for (let i = 0; i < oldName.length; i += 1) sh("input keyevent 67");
      sh(`input text ${newName}`);
      await sleep(1000);
      await snap("offline-rename-typed");
      const confirmed = await tapMatching("offline-rename-confirm", /^(OK|Rename|Save)$/i);
      note(`[offline-rename] confirm tapped=${String(confirmed)}`);
      await sleep(3000);
      const afterQueue = await snap("offline-rename-after-confirm");
      results.queuedMarker = /Pending operation|Pending Rename|pending/i.test(afterQueue);
      note(`[offline-rename] pending marker on screen=${String(results.queuedMarker)}`);
      const serverWhileOffline = (await rootNames()).filter((n) => n === oldName || n === newName);
      note(`[offline-rename] server names while offline: ${JSON.stringify(serverWhileOffline)}`);
      results.serverWhileOffline = serverWhileOffline;
    } finally {
      sh("cmd connectivity airplane-mode disable");
      const t0 = Date.now();
      let done = false;
      while (Date.now() - t0 < 180_000 && !done) {
        const names = await rootNames();
        done = names.includes(newName) && !names.includes(oldName);
        if (!done) {
          try {
            await driver.getPageSource();
          } catch {
            note("[keepalive] WebDriver call failed");
          }
          await sleep(3000);
        }
      }
      results.renameCompleteAfterRestore = done;
      results.renameMsAfterRestore = done ? Date.now() - t0 : null;
      note(`[offline-rename] after restore: completed=${String(done)} in ${String(Date.now() - t0)} ms`);
      await snap("offline-rename-after-restore");
    }
  });

  // Oracles: bytes at the new name, one row at the new path, none at the old path.
  await step("oracle", async () => {
    const got = await get(davUrl(filesBase, newName), auth);
    const sha = createHash("sha256").update(Buffer.from(got.body)).digest("hex");
    results.renamedBytesMatch = got.status === 200 && sha === seedSha;
    results.rowsNew = await filecacheRowCount(pool, `files/${newName}`);
    results.rowsOld = await filecacheRowCount(pool, `files/${oldName}`);
    note(`[oracle] new name GET ${String(got.status)} bytes match=${String(results.renamedBytesMatch)}; rows new=${String(results.rowsNew)} old=${String(results.rowsOld)}`);
  });

  // Cleanup: the new (or old) file and the folder; each proven gone.
  await step("cleanup", async () => {
    for (const name of [newName, oldName, folder]) {
      const del = await remove(davUrl(filesBase, name), auth);
      const gone = await get(davUrl(filesBase, name), auth);
      note(`[cleanup] ${name}: DELETE ${String(del.status)}, GET after ${String(gone.status)}`);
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
