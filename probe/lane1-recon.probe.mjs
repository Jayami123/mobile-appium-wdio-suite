// Lane 1 live probe, round 7. Lives only on chore/2026-11-29-p3-lane1-live-probe (never merged).
// Settled from rounds 1 to 6: the Lane 0 login, then com.nextcloud.client forward; permission dialogs cleared by
// observed resource id; the airplane cut (proven in 7 of 7 runs); deep idle (IDLE in 5 of 5 runs).
// Round 7 finds the seeded file by pull-to-refresh and scrolling (search returns no rows for a new upload), opens
// the two FAB upload items by their observed resource ids, and attempts an offline rename with airplane on.
// Every tap uses a selector observed in an earlier dump; each step has a dump before it. No credential is printed.
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { remote } from "webdriverio";
import { Evidence } from "../dist-test/src/fixtures/evidence.js";
import { readHarnessSecrets } from "../dist-test/src/fixtures/harness-secrets.js";
import { findSecretNames } from "../dist-test/src/oracles/secret-scan.js";
import { APPIUM, NEXTCLOUD_APP, NEXTCLOUD_ORIGIN_FROM_RUNNER, sessionCapabilities } from "../dist-test/wdio.conf.js";
import {
  assertConnected,
  enterServerAddress,
  grantAccess,
  openLoginFromFirstRun,
  startLoginFlowInWebView,
  submitCredentials,
} from "../dist-test/src/page-objects/nextcloud/login.page.js";
import { basicAuthorization, davUrl, get, OWNER_USER, ownerFilesBase, put, remove } from "../dist-test/src/oracles/webdav.js";

const ROOT = process.cwd();
const ART = join(ROOT, "artifacts", "lane1-probe");
mkdirSync(ART, { recursive: true });
const ev = new Evidence(ART);
const LOG = join(ART, "probe-log.txt");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function note(line) {
  appendFileSync(LOG, `${line}\n`);
  console.log(line);
}
function adbRun(args) {
  const r = spawnSync("adb", args, { encoding: "utf8", timeout: 90_000, maxBuffer: 64 * 1024 * 1024 });
  return { code: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() };
}
const sh = (cmd) => adbRun(["shell", cmd]);
const back = () => sh("input keyevent 4");

// Raw HTTP GET from inside the emulator. "ok" only for an HTTP/1.x 200 answer. Output is printed, never hidden.
const REQ_LOCAL = join(ROOT, ".cache", "lane1-status-req.txt");
mkdirSync(join(ROOT, ".cache"), { recursive: true });
writeFileSync(REQ_LOCAL, "GET /status.php HTTP/1.0\r\nHost: 10.0.2.2:8080\r\nConnection: close\r\n\r\n");
adbRun(["push", REQ_LOCAL, "/data/local/tmp/status-req.txt"]);
function emulatorGet() {
  const r = sh("toybox nc -w 5 10.0.2.2 8080 < /data/local/tmp/status-req.txt; echo rc=$?");
  const firstLine = r.out.split("\n").find((l) => /HTTP\//.test(l)) ?? "";
  return { ok: /HTTP\/1\.[01] 200/.test(r.out), firstLine: firstLine.trim(), raw: r.out.slice(0, 300) };
}
async function pollGet(expectOk, timeoutMs) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeoutMs) {
    last = emulatorGet();
    if (last.ok === expectOk) return { reached: true, ms: Date.now() - start, last };
    await sleep(3000);
  }
  return { reached: false, ms: Date.now() - start, last };
}

// Appium's page source names each element by its class (<android.widget.FrameLayout ...>), not <node>.
function parseNodes(xml) {
  const out = [];
  for (const m of xml.matchAll(/<([\w.$]+)\s([^>]*?)\/?>/g)) {
    if (m[1] === "hierarchy") continue;
    const a = {};
    for (const kv of m[2].matchAll(/([\w-]+)="([^"]*)"/g)) a[kv[1]] = kv[2];
    out.push(a);
  }
  return out;
}
function summarize(xml) {
  return parseNodes(xml)
    .filter((n) => n.clickable === "true" || n["resource-id"] || n["content-desc"] || n.text)
    .map((n) => ({
      text: n.text ?? "",
      desc: n["content-desc"] ?? "",
      rid: n["resource-id"] ?? "",
      cls: n.class ?? "",
      clickable: n.clickable ?? "",
      bounds: n.bounds ?? "",
    }));
}
function centerOf(bounds) {
  const m = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(bounds);
  if (m === null) return undefined;
  return { x: Math.round((Number(m[1]) + Number(m[3])) / 2), y: Math.round((Number(m[2]) + Number(m[4])) / 2) };
}

const secrets = readHarnessSecrets(ROOT);
const auth = basicAuthorization(OWNER_USER, secrets.ownerPassword);
const filesBase = ownerFilesBase(NEXTCLOUD_ORIGIN_FROM_RUNNER);
const seedName = `lane1-recon-${randomBytes(4).toString("hex")}.txt`;
const seedRowSelector = `android=new UiSelector().resourceId("com.nextcloud.client:id/Filename").text("${seedName}")`;
const results = {};

let driver;
async function snap(label) {
  const xml = await driver.getPageSource();
  await ev.capture(label, xml);
  writeFileSync(join(ART, `nodes-${label}.json`), JSON.stringify(summarize(xml), null, 1));
  return xml;
}
async function step(label, body) {
  try {
    return await body();
  } catch (error) {
    note(`[${label}] STEP ERROR: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
}
async function rowExists() {
  return driver.$(seedRowSelector).then((el) => el.isExisting());
}
// Pull to refresh at the top of the list, then scroll down until the seeded row (exact name) is on screen.
async function scrollToSeedRow(label) {
  sh("input swipe 160 200 160 480 400");
  await sleep(3000);
  for (let i = 0; i < 10; i += 1) {
    if (await rowExists()) {
      note(`[${label}] seeded row found after ${String(i)} scroll(s)`);
      return true;
    }
    sh("input swipe 160 500 160 220 400");
    await sleep(1500);
  }
  note(`[${label}] seeded row NOT found after 10 scrolls`);
  return false;
}
async function longPressSeed(label) {
  await snap(`${label}-before`);
  note(`[${label}] seeded row exists=${await rowExists()}`);
  const row = await driver.$(seedRowSelector);
  await driver.execute("mobile: longClickGesture", { elementId: row.elementId, duration: 1000 });
  await sleep(1500);
  const menuXml = await snap(`${label}-menu`);
  note(`[${label}] menu items: ${JSON.stringify(summarize(menuXml).filter((n) => n.text).map((n) => n.text))}`);
  return menuXml;
}
// Dump first, then tap the first node whose text or description matches; the tap point is that node's center.
async function tapMatching(label, regex) {
  const xml = await snap(`${label}-before`);
  const hit = summarize(xml).find((n) => regex.test(n.text) || regex.test(n.desc));
  note(`[${label}] match ${String(regex)} -> ${hit ? JSON.stringify(hit) : "NO MATCH"}`);
  if (hit === undefined) return false;
  const c = centerOf(hit.bounds);
  if (c === undefined) return false;
  sh(`input tap ${c.x} ${c.y}`);
  await sleep(1500);
  return true;
}

async function main() {
  // 1. Login through the Lane 0 route (unchanged). Failure here is an ESCALATE condition.
  driver = await remote({
    hostname: APPIUM.hostname,
    port: APPIUM.port,
    path: APPIUM.path,
    logLevel: "warn",
    capabilities: sessionCapabilities(NEXTCLOUD_APP),
  });
  await openLoginFromFirstRun(driver, ev);
  await enterServerAddress(driver, ev, "http://10.0.2.2:8080");
  await startLoginFlowInWebView(driver, ev);
  await submitCredentials(driver, ev, OWNER_USER, secrets.ownerPassword);
  await grantAccess(driver, ev);
  await assertConnected(driver, ev);
  note("[login] connected through the Lane 0 route");

  // Bring com.nextcloud.client forward (the login WebView stays on top), then clear permission dialogs by observed id.
  sh("am start -n com.nextcloud.client/com.nmc.android.ui.LauncherActivity");
  await sleep(6000);
  const denyIds = ["com.android.permissioncontroller:id/permission_deny_button", "android:id/button3"];
  for (let i = 0; i < 4; i += 1) {
    const cur = await driver.getPageSource();
    const denyId = denyIds.find((id) => cur.includes(`resource-id="${id}"`));
    if (denyId === undefined) break;
    await driver.$(`android=new UiSelector().resourceId("${denyId}")`).click();
    note(`[relaunch] permission dialog ${String(i + 1)}: tapped ${denyId} (id from dump)`);
    await sleep(2000);
  }
  await snap("file-list-start");
  note(`[relaunch] nextcloud file list on screen: ${(await driver.getPageSource()).includes('package="com.nextcloud.client"')}`);

  // 2. Seed a root file through WebDAV, then pull to refresh and scroll until its exact row is on screen.
  await step("file-list", async () => {
    const seed = await put(davUrl(filesBase, seedName), auth, randomBytes(4096));
    note(`[seed] PUT status=${seed.status}`);
    const found = await scrollToSeedRow("file-list");
    await snap("file-list-seed-row");
    note(`[file-list] seeded row found=${found}`);
  });

  // 3. Long-press menu on the seeded row (rename, move, delete, available offline are the candidates).
  await step("long-press", async () => {
    await longPressSeed("longpress");
    await snap("longpress-closed-before");
    back();
    await sleep(1500);
    await snap("longpress-closed");
  });

  // 4. The two FAB upload items, opened by their observed resource ids (round 6 dump). One back returns to the list.
  async function fabItem(label, rid) {
    // The FAB hides while the list is scrolled down (round 7: absent after the scroll loop). Pull to refresh back to the top.
    sh("input swipe 160 200 160 480 400");
    await sleep(2500);
    await snap(`${label}-fab-before`);
    const fab = await driver.$('android=new UiSelector().resourceId("com.nextcloud.client:id/fab_main")');
    await fab.click();
    await sleep(1500);
    await snap(`${label}-menu`);
    const item = await driver.$(`android=new UiSelector().resourceId("${rid}")`);
    await item.click();
    note(`[${label}] tapped ${rid} (id from dump)`);
    await sleep(2500);
    await snap(`${label}-after-tap`);
    back();
    await sleep(1500);
    await snap(`${label}-closed`);
  }
  await step("upload-files", () => fabItem("upload-files", "com.nextcloud.client:id/menu_upload_files"));
  await step("upload-other-apps", () => fabItem("upload-other-apps", "com.nextcloud.client:id/menu_upload_from_app"));

  // 5. Offline rename attempt (OFF-004/008 primitive). Find the row online, then airplane on, long-press, tap a rename
  // item if the dump shows one, record, and restore the radio in finally (proven by a GET).
  await step("offline-rename", async () => {
    await scrollToSeedRow("offline-rename");
    sh("cmd connectivity airplane-mode enable");
    try {
      await sleep(3000);
      note(`[offline] GET while airplane ok=${emulatorGet().ok}`);
      await longPressSeed("offline-longpress");
      const tapped = await tapMatching("offline-rename", /rename/i);
      note(`[offline] rename tapped=${tapped}`);
      await snap("offline-after-rename-tap");
      back();
      await sleep(1500);
      await snap("offline-closed");
    } finally {
      sh("cmd connectivity airplane-mode disable");
      const restored = await pollGet(true, 60_000);
      note(`[offline] radio restored reached=${restored.reached} after_ms=${restored.ms}`);
      results.offlineRestored = restored.reached;
    }
  });

  // 6. Deep idle with the app on screen: enable deep, force-idle, snapshot the app while idle, then restore.
  await step("doze-deep", async () => {
    try {
      const out = [
        sh("dumpsys deviceidle enable deep").out,
        sh("cmd deviceidle force-idle").out,
        sh("dumpsys deviceidle get deep").out,
      ];
      note(`[doze] enable deep / force-idle / get deep -> ${out.join(" | ")}`);
      await snap("doze-deep-idle-forced");
    } finally {
      const restore = [sh("cmd deviceidle unforce").out, sh("dumpsys deviceidle disable deep").out, sh("dumpsys deviceidle get deep").out];
      note(`[doze] restore unforce / disable deep / get deep -> ${restore.join(" | ")}`);
    }
  });

  // 7. Cleanup: remove the seeded file and prove it is gone with a GET that must answer 404.
  await step("cleanup", async () => {
    const del = await remove(davUrl(filesBase, seedName), auth);
    note(`[cleanup] DELETE status=${del.status}`);
    const gone = await get(davUrl(filesBase, seedName), auth);
    note(`[cleanup] GET after delete status=${gone.status} (expect 404)`);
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

// Final network state check: the emulator must reach the server again (leak check for the probe itself).
const finalGet = emulatorGet();
note(`[leak-check] final GET ok=${finalGet.ok}`);
if (!finalGet.ok) exit = 1;

const logcat = adbRun(["logcat", "-d", "-v", "time"]).out;
writeFileSync(
  join(ART, "logcat-redacted.txt"),
  logcat
    .split("\n")
    .filter((line) => !/password|token|secret|authorization/i.test(line))
    .join("\n"),
  "utf8",
);
writeFileSync(join(ART, "probe-results.json"), JSON.stringify(results, null, 1));

// Fail closed: scan every artifact file for the credential values before anything is uploaded.
function scanDir(dir) {
  const hits = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) hits.push(...scanDir(path));
    else {
      const names = findSecretNames(new Uint8Array(readFileSync(path)), [
        { name: "OWNER_PASSWORD", value: secrets.ownerPassword },
        { name: "DB_PASSWORD", value: secrets.dbPassword },
      ]);
      for (const n of names) hits.push(`${entry}:${n}`);
    }
  }
  return hits;
}
const hits = scanDir(join(ROOT, "artifacts"));
if (hits.length > 0) {
  note(`[scan] credential values found in artifacts: ${hits.join(", ")}`);
  exit = 1;
}
process.exitCode = exit;
