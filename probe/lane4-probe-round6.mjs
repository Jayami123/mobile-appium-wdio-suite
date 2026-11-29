// PROBE ONLY (never merged). Round 6 for Lane 4.
// Fixes from round 5: the editor is polled (up to 20 s) instead of a single check after the geolocation dialog; each sync
// waits for a terminal state (Sync: finished, or "Network request failed") with a deadline instead of a fixed interval;
// a retry waits until the drawer shows "Synchronize" (idle) instead of "Cancel" (running); the proxy stage opens WebDAV
// settings from the main screen (selectWebDav opens the drawer itself). Cut timing is 1.0 s after the tap (round 4 used
// 1.1 s, which failed; round 5 used 0.3 s, which hung). Duplicate check: count server .md files that contain each marker.
import { mkdirSync, writeFileSync, appendFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import http from "node:http";
import { remote } from "webdriverio";
import { DatabaseSync } from "node:sqlite";
import { readHarnessSecrets } from "../dist/src/fixtures/harness-secrets.js";
import { Evidence } from "../dist/src/fixtures/evidence.js";
import { selectWebDav, fillWebDavSettings, saveAndVerify, JOPLIN_WEBDAV_URL_FROM_EMULATOR } from "../dist/src/page-objects/joplin/webdav-settings.page.js";
import { basicAuthorization, ownerFilesBase, davUrl, propfindDepth1, get, OWNER_USER } from "../dist/src/oracles/webdav.js";
import { APPIUM, JOPLIN_APP, sessionCapabilities } from "../dist/wdio.conf.js";

const ROOT = process.cwd();
const ART = join(ROOT, "artifacts", "lane4-probe", "round6");
mkdirSync(ART, { recursive: true });
const ev = new Evidence(join(ART, "ui"));
const note = (line) => appendFileSync(join(ART, "notes.txt"), `${new Date().toISOString()} ${line}\n`);
const save = (name, text) => writeFileSync(join(ART, name), text, "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const suffix = randomBytes(4).toString("hex");
const D = { title: `l4-probe-d-${suffix}`, body: `l4 probe body d ${suffix}` };
const E = { title: `l4-probe-e-${suffix}`, body: `l4 probe body e ${suffix}` };

function sh(cmd, timeout = 30000) {
  try { return { ok: true, out: execFileSync("adb", ["shell", cmd], { encoding: "utf8", timeout }) }; }
  catch (e) { return { ok: false, out: String(e.stdout ?? "") + String(e.stderr ?? "") }; }
}
function host(args, timeout = 60000) {
  try { return { ok: true, out: execFileSync("adb", args, { encoding: "utf8", timeout, maxBuffer: 256 * 1024 * 1024 }) }; }
  catch (e) { return { ok: false, out: String(e.stdout ?? "") + String(e.stderr ?? "") }; }
}
const logcatNow = () => host(["logcat", "-d"]).out;
const scrub = (text) => text.split("\n").filter((l) => !/password|token|secret|authorization/i.test(l)).join("\n");
async function step(label, fn) {
  note(`STEP ${label} begin`);
  try { const r = await fn(); note(`STEP ${label} ok`); return r; }
  catch (e) { note(`STEP ${label} FAILED: ${e?.message ?? e}`); return undefined; }
}

const secrets = readHarnessSecrets(ROOT);
const auth = basicAuthorization(OWNER_USER, secrets.ownerPassword);
const JOPLIN_ROOT = davUrl(ownerFilesBase("http://127.0.0.1:8080"), "Joplin");
const PROXY_URL = "http://10.0.2.2:18080/remote.php/dav/files/qa-owner/Joplin";

let driver;
const airplane = (on) => sh(`cmd connectivity airplane-mode ${on ? "enable" : "disable"}`);

// ---- proxy (probe only): pass-through, or 503/429 on demand ----
const proxy = { mode: "pass", log: [] };
const proxyServer = http.createServer((req, res) => {
  if (proxy.mode === "503" || proxy.mode === "429") {
    const code = proxy.mode === "503" ? 503 : 429;
    const headers = { "Content-Type": "text/plain" };
    if (code === 429) headers["Retry-After"] = "30";
    res.writeHead(code, headers);
    res.end("probe-injected\n");
    proxy.log.push(`${new Date().toISOString()} ${req.method} ${req.url} -> injected ${code}`);
    return;
  }
  const up = http.request({ host: "127.0.0.1", port: 8080, path: req.url, method: req.method, headers: req.headers }, (ures) => {
    res.writeHead(ures.statusCode ?? 502, ures.headers);
    ures.pipe(res);
    proxy.log.push(`${new Date().toISOString()} ${req.method} ${req.url} host=${req.headers.host} -> ${ures.statusCode}`);
  });
  up.on("error", (e) => { res.writeHead(502); res.end(); proxy.log.push(`upstream error ${e.message}`); });
  req.pipe(up);
});
await new Promise((r) => proxyServer.listen(18080, "127.0.0.1", r));

async function serverNames() {
  const listing = await propfindDepth1(JOPLIN_ROOT, auth);
  const body = Buffer.from(listing.body).toString("utf8");
  return [...body.matchAll(/<d:href>([^<]+\.md)<\/d:href>/g)].map((m) => decodeURIComponent(m[1]).split("/").pop());
}
// Counts .md files whose body contains the marker (duplicates show as > 1).
async function countWithMarker(marker) {
  let count = 0;
  for (const name of await serverNames()) {
    const r = await get(davUrl(JOPLIN_ROOT, name), auth);
    if (Buffer.from(r.body).toString("utf8").includes(marker)) count += 1;
  }
  return count;
}
async function pollUntilVisible(marker, startMs, timeoutMs) {
  while (Date.now() - startMs < timeoutMs) {
    if ((await countWithMarker(marker)) > 0) return Date.now() - startMs;
    await sleep(500);
  }
  return null;
}
// Waits for the sync to reach a terminal state in logcat: "Sync: finished" or "Network request failed". Deadline-based.
async function waitForSyncOutcome(timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const log = logcatNow();
    const failed = /Network request failed/.test(log);
    const finished = /Sync: finished/.test(log);
    if (finished) return { outcome: failed ? "finished-after-network-error" : "finished", ms: Date.now() - start };
    if (failed && Date.now() - start > 5000) return { outcome: "network-error-no-finish-yet", ms: Date.now() - start };
    await sleep(1000);
  }
  return { outcome: "timeout", ms: timeoutMs };
}

async function ensureMain(label) {
  for (let i = 0; i < 6; i++) {
    const src = await driver.getPageSource();
    if (src.includes('content-desc="Add new"')) return src;
    await ev.capture(`nav-${label}-${i}`, src);
    await driver.back();
    await sleep(1500);
  }
  throw new Error(`ensureMain ${label}: main not reached`);
}

async function dismissGeolocationPrompt(label) {
  const src = await driver.getPageSource();
  if (!src.includes('content-desc="No"') || !src.includes("Save geolocation?")) return;
  await ev.capture(`${label}-geo-prompt`, src);
  await (await driver.$('android=new UiSelector().description("No")')).click();
  note(`${label}: geolocation prompt dismissed`);
}

async function createNote(n, label) {
  await ensureMain(label);
  await (await driver.$('android=new UiSelector().description("Add new")')).click();
  await sleep(1500);
  await (await driver.$('android=new UiSelector().description("New note")')).click();
  await sleep(2000);
  await dismissGeolocationPrompt(label);
  let edits = [];
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    edits = await driver.$$('android=new UiSelector().className("android.widget.EditText")');
    if (edits.length >= 2) break;
    await sleep(1000);
  }
  await ev.capture(`${label}-editor`, await driver.getPageSource());
  note(`createNote ${label}: EditText=${edits.length}`);
  if (edits.length < 2) throw new Error(`createNote ${label}: editor fields not found within 20 s`);
  await edits[0].setValue(n.title);
  try { if (await driver.isKeyboardShown()) await driver.hideKeyboard(); } catch {}
  await edits[1].setValue(n.body);
  try { if (await driver.isKeyboardShown()) await driver.hideKeyboard(); } catch {}
  await driver.back();
  await sleep(2500);
  const list = await ensureMain(`${label}-after-save`);
  if (!list.includes(n.title)) throw new Error(`createNote ${label}: title not on list`);
}

async function openDrawer(label) {
  await ensureMain(label);
  await (await driver.$('android=new UiSelector().description("Sidebar")')).click();
  await sleep(2000);
  const src = await ev.capture(`${label}-drawer`, await driver.getPageSource());
  const m = src.match(/content-desc="1\. Welcome to Joplin!"[^>]*bounds="\[(\d+),/);
  const x = m ? Number(m[1]) : null;
  if (x === null || x < 100) throw new Error(`openDrawer ${label}: not confirmed x=${String(x)}`);
  return src;
}

// Waits until the drawer shows "Synchronize" (idle), not "Cancel" (running). Deadline-based.
async function waitIdleDrawer(label, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const src = await driver.getPageSource();
    if (src.includes('content-desc="Synchronize"') && !src.includes('content-desc="Cancel"')) return Date.now() - start;
    await sleep(1000);
  }
  await ev.capture(`${label}-never-idle`, await driver.getPageSource());
  return null;
}

async function tapSynchronize(label) {
  await openDrawer(label);
  host(["logcat", "-c"]);
  await (await driver.$('android=new UiSelector().description("Synchronize")')).click();
  return Date.now();
}

await step("S0 session + WebDAV (direct 8080)", async () => {
  driver = await remote({
    hostname: APPIUM.hostname, port: APPIUM.port, path: APPIUM.path, logLevel: "warn",
    capabilities: { ...sessionCapabilities(JOPLIN_APP), "appium:newCommandTimeout": 900 },
  });
  await selectWebDav(driver, ev);
  await fillWebDavSettings(driver, ev, JOPLIN_WEBDAV_URL_FROM_EMULATOR, OWNER_USER, secrets.ownerPassword);
  await saveAndVerify(driver, ev, JOPLIN_WEBDAV_URL_FROM_EMULATOR, OWNER_USER);
});

try {
  await step("S1 offline note D, server must not have it, then reconnect and sync", async () => {
    airplane(true);
    await sleep(2000);
    await createNote(D, "noteD");
    const offline = await countWithMarker(D.body);
    note(`S1 D on server while offline: ${offline} file(s)`);
    airplane(false);
    await sleep(4000);
    const t = await tapSynchronize("sync-d");
    const ms = await pollUntilVisible(D.body, t, 180000);
    const outcome = await waitForSyncOutcome(30000);
    const idle = await waitIdleDrawer("sync-d", 60000);
    const dups = await countWithMarker(D.body);
    note(`S1 D time-to-visible=${ms}ms outcome=${JSON.stringify(outcome)} idle-after=${idle}ms D-files=${dups}`);
    save("s1-logcat.txt", scrub(logcatNow()));
  });

  await step("S2 offline note E, cut at 1.0 s after the tap, restore, wait for outcome, then retry only if idle", async () => {
    airplane(true);
    await sleep(2000);
    await createNote(E, "noteE");
    note(`S2 E on server while offline: ${await countWithMarker(E.body)} file(s)`);
    airplane(false);
    await sleep(4000);
    const t = await tapSynchronize("cut-e");
    await sleep(1000);
    airplane(true);
    note("S2 cut enabled at 1.0 s after the tap");
    let outcome;
    try {
      outcome = await waitForSyncOutcome(45000);
    } finally {
      airplane(false);
      note("S2 cut restored");
    }
    note(`S2 outcome during/after cut: ${JSON.stringify(outcome)}`);
    save("s2-logcat-cut.txt", scrub(logcatNow()));
    const visibleAfter = await pollUntilVisible(E.body, Date.now(), 120000);
    note(`S2 E visible on server ${visibleAfter === null ? "NOT within 120 s" : `at ${visibleAfter}ms after restore, no retry`}`);
    const idle = await waitIdleDrawer("cut-e", 60000);
    note(`S2 drawer idle after ${idle}ms`);
    if (visibleAfter === null) {
      const t2 = await tapSynchronize("retry-e");
      const ms2 = await pollUntilVisible(E.body, t2, 180000);
      note(`S2 manual retry time-to-visible=${ms2}ms`);
    }
    note(`S2 E-files=${await countWithMarker(E.body)}`);
    save("s2-logcat-final.txt", scrub(logcatNow()));
  });

  await step("S3 proxy 503 and 429 against the real app (WebDAV settings from main)", async () => {
    await ensureMain("proxy");
    await selectWebDav(driver, ev);
    await fillWebDavSettings(driver, ev, PROXY_URL, OWNER_USER, secrets.ownerPassword);
    await saveAndVerify(driver, ev, PROXY_URL, OWNER_USER);
    for (const mode of ["503", "429"]) {
      proxy.mode = mode;
      const t = await tapSynchronize(`sync-${mode}`);
      const outcome = await waitForSyncOutcome(120000);
      await sleep(2000);
      await ev.capture(`status-${mode}`, await driver.getPageSource());
      save(`s3-logcat-${mode}.txt`, scrub(logcatNow()));
      note(`S3 mode=${mode} outcome=${JSON.stringify(outcome)} elapsed=${Date.now() - t}ms proxy-lines=${proxy.log.length}`);
      await ensureMain(`after-${mode}`);
    }
    proxy.mode = "pass";
    const t3 = await tapSynchronize("sync-pass");
    const recovered = await pollUntilVisible(D.body, t3, 150000);
    note(`S3 recovery after pass: D visible ms=${recovered}`);
    save("s3-proxy-log.txt", proxy.log.join("\n") + "\n");
  });
} finally {
  airplane(false);
  note("airplane restored in finally");
}

await step("S4 close session", async () => { if (driver) await driver.deleteSession(); });
proxyServer.close();

await step("S5 SQLite read (raw file stays outside artifacts)", async () => {
  host(["root"]);
  await sleep(2000);
  const tmp = join(tmpdir(), `l4-probe-${suffix}`);
  mkdirSync(tmp, { recursive: true });
  const dbPath = join(tmp, "joplin.sqlite");
  try {
    writeFileSync(dbPath, execFileSync("adb", ["exec-out", "cat", "/data/data/net.cozic.joplin/databases/joplin.sqlite"], { maxBuffer: 256 * 1024 * 1024 }));
    const db = new DatabaseSync(dbPath, { readOnly: true });
    const counts = {};
    for (const t of ["notes", "sync_items", "deleted_items"]) counts[t] = db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c;
    const probeNotes = db.prepare("SELECT title, is_conflict FROM notes WHERE title LIKE 'l4-probe-%'").all();
    db.close();
    save("s5-sqlite-report.json", JSON.stringify({ counts, probeNotes }, null, 2));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

save("s6-logcat-final.txt", scrub(logcatNow()));
note("round6 done");
