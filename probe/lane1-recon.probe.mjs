// Lane 1 live probe, round 2. Lives only on chore/2026-11-29-p3-lane1-live-probe (never merged).
// Round 1 finding: after Login Flow v2 the app stays behind a "WebView Browser Tester" page (Account connected), so
// round 1 steps ran on the wrong app. Round 2 brings com.nextcloud.client forward first, then repeats the file-list,
// long-press, upload-entry, offline rename attempt, airplane and mobile-data cuts, and the deep-idle matrix.
// Taps use a node found in a dump taken just before the tap (text or content description), never a guessed id.
// No credential is printed.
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

// Appium's UiAutomator2 page source names each element by its class (<android.widget.FrameLayout ...>), not <node>.
// Round 1 and round 2 used a <node> pattern and matched nothing, so the dumps were empty (PROBE BUG, fixed in round 3).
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
// Dump first, then tap the first node whose text or content description matches; the tap point is that node's center.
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
// Selector for the seeded file's result row: the filename resource id (seen in the round 4 dump) with the exact name.
function seedRowSelector() {
  return `android=new UiSelector().resourceId("com.nextcloud.client:id/filename").text("${seedName}")`;
}
async function longPressSeed(label) {
  await snap(`${label}-before`);
  const row = await driver.$(seedRowSelector());
  note(`[${label}] seeded row (exact text, filename id) exists=${await row.isExisting()}`);
  await driver.execute("mobile: longClickGesture", { elementId: row.elementId, duration: 1000 });
  await sleep(1500);
  return snap(`${label}-menu`);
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

  // Bring com.nextcloud.client forward (round 1: the login WebView stayed on top). The launcher activity is the pinned one.
  sh("am start -n com.nextcloud.client/com.nmc.android.ui.LauncherActivity");
  await sleep(6000);
  const beforeDialog = await snap("relaunch-before-dialog");
  note(`[relaunch] nextcloud package on screen: ${beforeDialog.includes('package="com.nextcloud.client"')}`);
  // Round 3: a notification dialog, then a "Storage permissions" dialog (android:id/button3 = "Don't ask") appeared.
  // Clear dialogs one at a time, each by an observed resource id found in a fresh dump, at most four.
  const denyIds = ["com.android.permissioncontroller:id/permission_deny_button", "android:id/button3"];
  for (let i = 0; i < 4; i += 1) {
    const cur = await driver.getPageSource();
    const denyId = denyIds.find((id) => cur.includes(`resource-id="${id}"`));
    if (denyId === undefined) break;
    await driver.$(`android=new UiSelector().resourceId("${denyId}")`).click();
    note(`[relaunch] permission dialog ${String(i + 1)}: tapped ${denyId} (id from dump)`);
    await sleep(2000);
  }
  const afterLogin = await snap("file-list-after-login");
  note(`[relaunch] nextcloud package on screen after dialog: ${afterLogin.includes('package="com.nextcloud.client"')}`);

  // 2. Seed a root file through WebDAV, then pull to refresh and wait for it to show.
  await step("file-list", async () => {
    const seed = await put(davUrl(filesBase, seedName), auth, randomBytes(4096));
    note(`[seed] PUT status=${seed.status}`);
    // Round 4: the seeded file sits below the fold of the A-Z list (folders first). Use the in-app search instead.
    await snap("file-list-before-search");
    const searchBox = await driver.$('android=new UiSelector().resourceId("com.nextcloud.client:id/search_text")');
    await searchBox.click();
    await sleep(2000);
    await snap("search-opened");
    sh(`input text ${seedName}`);
    // Round 5 false positive: a page-source substring match hit the search box, which holds the typed name. Check the
    // result row itself: the filename resource id with the exact text.
    let seen = false;
    for (let i = 0; i < 10 && !seen; i += 1) {
      await sleep(3000);
      seen = await (await driver.$(seedRowSelector())).isExisting();
    }
    note(`[file-list] seeded file row (filename id, exact text) in search results: ${seen}`);
    await snap("search-results");
  });

  // 3. Long-press menu on the seeded file, then the upload entry candidates on the file list.
  await step("long-press", async () => {
    const menuXml = await longPressSeed("longpress");
    note(`[long-press] menu items: ${JSON.stringify(summarize(menuXml).filter((n) => n.text).map((n) => n.text))}`);
    back();
    await sleep(1500);
    await snap("after-longpress-back");
  });
  // Opens the FAB ("Add or upload", id from the round 4 dump), then taps one menu item by its dumped text.
  // One back returns to the list: the FAB sheet closes on the item tap, and the item opens its own screen.
  async function fabItem(label, regex) {
    await snap(`${label}-fab-before`);
    const fab = await driver.$('android=new UiSelector().resourceId("com.nextcloud.client:id/fab_main")');
    await fab.click();
    await sleep(1500);
    const tapped = await tapMatching(label, regex);
    note(`[${label}] item tapped=${tapped}`);
    await sleep(2500);
    await snap(`${label}-after-tap`);
    back();
    await sleep(1500);
    await snap(`${label}-closed`);
  }
  await step("upload-entry", async () => {
    // Leave search mode first (round 5: the FAB is absent on the search screen). "Navigate up" was seen in the dump.
    await snap("before-leave-search");
    const up = await driver.$('android=new UiSelector().description("Navigate up")');
    if (await up.isExisting()) {
      await up.click();
      note("[upload] left search mode via Navigate up (desc from dump)");
      await sleep(2000);
    }
    const xml = await snap("upload-entry-before");
    const fabNodes = summarize(xml).filter((n) => n.rid === "com.nextcloud.client:id/fab_main");
    note(`[upload] fab candidates from dump: ${JSON.stringify(fabNodes)}`);
    if (fabNodes.length === 0) return;
    await fabItem("upload-files", /^Upload files$/);
    await fabItem("upload-from-other-apps", /^Upload content from other apps$/);
  });

  // 4. Offline rename attempt (OFF-004/008 primitive). Airplane on, long-press the seed, tap a Rename item if the dump
  // shows one, record what happens, then restore the radio in finally and prove it.
  await step("offline-rename", async () => {
    // The upload step left search mode: search for the seeded file again while online, before the cut.
    const searchAgain = await driver.$('android=new UiSelector().resourceId("com.nextcloud.client:id/search_text")');
    await searchAgain.click();
    await sleep(2000);
    sh(`input text ${seedName}`);
    let rowBack = false;
    for (let i = 0; i < 10 && !rowBack; i += 1) {
      await sleep(3000);
      rowBack = await (await driver.$(seedRowSelector())).isExisting();
    }
    note(`[offline] seeded row back in search before the cut: ${rowBack}`);
    try {
      const cut = sh("cmd connectivity airplane-mode enable");
      note(`[offline] airplane enable exit=${cut.code}`);
      await sleep(3000);
      note(`[offline] GET while airplane ok=${emulatorGet().ok}`);
      await longPressSeed("offline-longpress");
      const tapped = await tapMatching("offline-rename", /rename/i);
      note(`[offline] rename tapped=${tapped}`);
      await snap("offline-after-rename-tap");
      back();
      await sleep(1000);
      back();
      await sleep(1500);
      await snap("offline-rename-closed");
    } finally {
      sh("cmd connectivity airplane-mode disable");
      const restored = await pollGet(true, 60_000);
      note(`[offline] radio restored reached=${restored.reached} after_ms=${restored.ms}`);
      results.offlineRestored = restored.reached;
    }
  });

  // 5. Cut matrix on the file-list screen: airplane and mobile data. svc wifi is already refused (round 1: GET 200 while cut).
  // Round 3: svc data does not cut 10.0.2.2 (route moves eth0 -> wlan0, GET stays 200). Airplane mode is the cut
  // primitive (3 of 3 runs). Run airplane twice to test reliability, with the route printed each time.
  for (const c of [
    { id: "airplane-1", cut: "cmd connectivity airplane-mode enable", restore: "cmd connectivity airplane-mode disable" },
    { id: "airplane-2", cut: "cmd connectivity airplane-mode enable", restore: "cmd connectivity airplane-mode disable" },
  ]) {
    await step(`net-${c.id}`, async () => {
      try {
        note(`[net:${c.id}] route before cut: ${sh("ip route get 10.0.2.2").out.replace(/\s+/g, " ").slice(0, 160)}`);
        sh(c.cut);
        await sleep(3000);
        const during = emulatorGet();
        note(`[net:${c.id}] route during cut: ${sh("ip route get 10.0.2.2").out.replace(/\s+/g, " ").slice(0, 160)}`);
        note(`[net:${c.id}] GET while cut ok=${during.ok} raw=${during.raw.slice(0, 120)}`);
        await snap(`net-cut-${c.id}`);
      } finally {
        sh(c.restore);
        const back2 = await pollGet(true, 60_000);
        note(`[net:${c.id}] restored reached=${back2.reached} after_ms=${back2.ms}`);
        results[`cut-${c.id}-restored`] = back2.reached;
      }
    });
  }

  // 6. Deep idle with the app on screen: enable deep, force-idle, snapshot the app while idle, unforce, disable deep.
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
  // Standby bucket: round 1 showed `cmd activity set-standby-bucket` accepted silently with no change. Try the `am` form.
  for (const cmd of [
    "am set-standby-bucket com.nextcloud.client 40",
    "am get-standby-bucket com.nextcloud.client",
    "am set-standby-bucket com.nextcloud.client 10",
    "am get-standby-bucket com.nextcloud.client",
  ]) {
    const r = sh(cmd);
    note(`[bucket] $ ${cmd} -> exit=${r.code} out=${r.out.replace(/\s+/g, " ").slice(0, 200)}`);
  }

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
