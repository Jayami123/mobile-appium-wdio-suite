// Lane 1 live probe, round 1 (recon). Lives only on chore/2026-11-29-p3-lane1-live-probe (never merged).
// Walks: Lane 0 login route, file list dump, long-press menu on a server-seeded file, upload entry candidates,
// the network-cut matrix (airplane, svc wifi, svc data, emulator gsm speed) with a raw GET proof, and the Doze and
// standby matrix. Every UI action is preceded by a page source dump and a screenshot. No credential is printed.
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

// Raw HTTP GET from inside the emulator. Prints the status line; "ok" only for an HTTP/1.x 200 answer.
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

function parseNodes(xml) {
  const out = [];
  for (const m of xml.matchAll(/<node\b([^>]*?)\/?>/g)) {
    const a = {};
    for (const kv of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) a[kv[1]] = kv[2];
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
const back = () => sh("input keyevent 4");

async function main() {
  // 1. Login through the Lane 0 route. A failure here is an ESCALATE condition (regression since Lane 0).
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
  await sleep(8000);

  // 2. File list. Seed one root file through WebDAV (server-side, oracle-side), then pull to refresh.
  await step("file-list", async () => {
    await snap("file-list-after-login");
    const seed = await put(davUrl(filesBase, seedName), auth, randomBytes(4096));
    note(`[seed] PUT ${seedName} status=${seed.status}`);
    await snap("file-list-before-refresh");
    adbRun(["shell", "input swipe 160 200 160 480 400"]);
    let seen = false;
    for (let i = 0; i < 10 && !seen; i += 1) {
      await sleep(3000);
      seen = (await driver.getPageSource()).includes(seedName);
    }
    note(`[file-list] seeded file visible after refresh: ${seen}`);
    await snap("file-list-after-refresh");
  });

  // 3. Long-press menu on the seeded file (rename, move, delete, available offline, ... are the candidates).
  await step("long-press", async () => {
    const row = await driver.$(`android=new UiSelector().textContains("${seedName}")`);
    await snap("before-longpress");
    await driver.execute("mobile: longClickGesture", { elementId: row.elementId, duration: 1000 });
    await sleep(1500);
    const menuXml = await snap("longpress-menu");
    note(`[long-press] menu items: ${JSON.stringify(summarize(menuXml).filter((n) => n.text).map((n) => n.text))}`);
    back();
    await sleep(1500);
    await snap("after-longpress-back");
  });

  // 4. Upload entry candidates on the file list (resource id or content description, from the dump only).
  await step("upload-entry", async () => {
    const xml = await snap("upload-entry-before");
    const cands = summarize(xml).filter(
      (n) => /fab|add|upload|plus|new|create/i.test(n.rid) || /upload|add|new|create|plus/i.test(n.desc),
    );
    note(`[upload] candidates from dump: ${JSON.stringify(cands)}`);
    const tapTarget = cands.find((n) => n.rid !== "") ?? cands[0];
    if (tapTarget === undefined) {
      note("[upload] no upload entry candidate in the dump");
      return;
    }
    const el =
      tapTarget.rid !== ""
        ? await driver.$(`android=new UiSelector().resourceId("${tapTarget.rid}")`)
        : await driver.$(`android=new UiSelector().description("${tapTarget.desc}")`);
    await el.click();
    await sleep(1500);
    const menu = await snap("upload-menu");
    note(`[upload] menu items after tapping ${tapTarget.rid || tapTarget.desc}: ${JSON.stringify(summarize(menu).filter((n) => n.text).map((n) => n.text))}`);
    back();
    await sleep(1500);
    await snap("upload-menu-back");
  });

  // 5. Network-cut matrix. Each cut is proven by a raw GET that must fail, and restored by a GET that must pass.
  await step("net-baseline", async () => {
    const base = emulatorGet();
    note(`[net] baseline GET ok=${base.ok} line=${base.firstLine}`);
    results.baselineOk = base.ok;
  });
  const cuts = [
    { id: "airplane", cut: "cmd connectivity airplane-mode enable", restore: "cmd connectivity airplane-mode disable" },
    { id: "svc-wifi", cut: "svc wifi disable", restore: "svc wifi enable" },
    { id: "svc-data", cut: "svc data disable", restore: "svc data enable" },
  ];
  for (const c of cuts) {
    let restored = false;
    await step(`net-${c.id}`, async () => {
      const cutOut = sh(c.cut);
      note(`[net:${c.id}] cut exit=${cutOut.code} out=${cutOut.out.slice(0, 160)}`);
      await sleep(3000);
      const during = emulatorGet();
      note(`[net:${c.id}] GET while cut ok=${during.ok} line=${during.firstLine} raw=${during.raw.slice(0, 120)}`);
      if (c.id === "airplane") note(`[net:airplane] settings airplane_mode_on=${sh("settings get global airplane_mode_on").out}`);
      await snap(`net-cut-${c.id}`);
      const rest = sh(c.restore);
      note(`[net:${c.id}] restore exit=${rest.code} out=${rest.out.slice(0, 160)}`);
      const back2 = await pollGet(true, 60_000);
      restored = back2.reached;
      note(`[net:${c.id}] restored reached=${back2.reached} after_ms=${back2.ms} line=${back2.last?.firstLine ?? ""}`);
      await snap(`net-restored-${c.id}`);
      results[`cut-${c.id}`] = { cutFailed: !during.ok, restored: back2.reached, restoreMs: back2.ms };
    });
    if (!restored) {
      note(`[net:${c.id}] network not restored; stopping the cut matrix`);
      sh(c.restore);
      break;
    }
  }
  await step("net-gsm-speed", async () => {
    const sp = adbRun(["emu", "network", "speed", "gsm"]);
    note(`[net:gsm] emu network speed gsm exit=${sp.code} out=${sp.out.slice(0, 160)}`);
    const t0 = Date.now();
    const slow = emulatorGet();
    note(`[net:gsm] GET under gsm ok=${slow.ok} ms=${Date.now() - t0} line=${slow.firstLine}`);
    const rs = adbRun(["emu", "network", "speed", "full"]);
    note(`[net:gsm] restore speed full exit=${rs.code} out=${rs.out.slice(0, 160)}`);
    const t1 = Date.now();
    const fast = emulatorGet();
    note(`[net:gsm] GET after full speed ok=${fast.ok} ms=${Date.now() - t1}`);
  });

  // 6. Doze and standby matrix. Every output is kept; the `get` lines are the state the device reports.
  const doze = [
    "dumpsys deviceidle enable deep",
    "dumpsys deviceidle get deep",
    "cmd deviceidle force-idle",
    "dumpsys deviceidle get deep",
    "cmd deviceidle unforce",
    "cmd deviceidle force-idle light",
    "dumpsys deviceidle get light",
    "cmd deviceidle unforce",
    "dumpsys battery unplug",
    "cmd deviceidle step",
    "dumpsys deviceidle get deep",
    "dumpsys battery reset",
    "cmd deviceidle unforce",
    "am set-inactive com.nextcloud.client true",
    "am get-inactive com.nextcloud.client",
    "am get-standby-bucket com.nextcloud.client",
    "cmd activity set-standby-bucket com.nextcloud.client 40",
    "cmd usagestats set-standby-bucket com.nextcloud.client 40",
    "am get-standby-bucket com.nextcloud.client",
    "am set-inactive com.nextcloud.client false",
  ];
  for (const cmd of doze) {
    const r = sh(cmd);
    note(`[doze] $ ${cmd} -> exit=${r.code} out=${r.out.replace(/\s+/g, " ").slice(0, 240)}`);
  }
  await step("doze-app-state", async () => {
    await snap("after-doze-matrix");
  });

  // 7. Facts about where the app keeps files (run-as works only on debuggable builds; the attempt is recorded).
  for (const cmd of [
    "pm path com.nextcloud.client",
    "run-as com.nextcloud.client ls /data/data/com.nextcloud.client/files",
    "ls /storage/emulated/0/Android/data/com.nextcloud.client/files",
    "ls /storage/emulated/0/Nextcloud",
  ]) {
    const r = sh(cmd);
    note(`[fs] $ ${cmd} -> exit=${r.code} out=${r.out.replace(/\s+/g, " ").slice(0, 240)}`);
  }

  // 8. Cleanup: remove the seeded file and prove it is gone with a GET that must answer 404.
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

// Logcat, with credential-bearing lines removed (same rule as Lane 0).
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
