// PROBE ONLY (never merged). Round 5 for Lane 4.
// Round 4 facts: a failed sync logs "Network request failed" and then "Sync: finished" with no on-screen error; no sync
// retry started in the ~2 min after the restore; note C was already on the server before the tap, so round 4's cut
// interrupted nothing. Round 5 makes each case deterministic:
//  S2  airplane ON, create note D (local only), confirm the server does not have it (offline queue);
//  S3  airplane OFF, tap Synchronize, poll the server every 0.5 s, record time-to-visible;
//  S4  airplane ON, create note E, airplane OFF, tap Synchronize, cut 0.3 s after the tap, restore after 30 s,
//      watch 90 s for an automatic retry (expected none), then tap Synchronize again and record time-to-visible;
//  S5  point Joplin at the probe proxy (127.0.0.1:18080, host 10.0.2.2:18080), inject 503, sync, capture the screen and
//      logcat; inject 429 (Retry-After 30), sync, capture; back to pass, sync, record recovery.
// The raw DB is read in-process at the end (table names and probe rows only). Airplane mode is restored in finally.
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
const ART = join(ROOT, "artifacts", "lane4-probe", "round5");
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
const scrubbedLogcat = () => host(["logcat", "-d"]).out.split("\n").filter((l) => !/password|token|secret|authorization/i.test(l)).join("\n");
async function step(label, fn) {
  note(`STEP ${label} begin`);
  try { const r = await fn(); note(`STEP ${label} ok`); return r; }
  catch (e) { note(`STEP ${label} FAILED: ${e?.message ?? e}`); return undefined; }
}

const secrets = readHarnessSecrets(ROOT);
const auth = basicAuthorization(OWNER_USER, secrets.ownerPassword);
const ownerBase = ownerFilesBase("http://127.0.0.1:8080");
const JOPLIN_ROOT = davUrl(ownerBase, "Joplin");
const PROXY_URL = "http://10.0.2.2:18080/remote.php/dav/files/qa-owner/Joplin";

let driver;
const airplane = (on) => sh(`cmd connectivity airplane-mode ${on ? "enable" : "disable"}`);

// ---- proxy (probe only) ----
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
// Finds the .md file whose body contains the marker (the note's title line).
async function fileWithMarker(marker) {
  for (const name of await serverNames()) {
    const r = await get(davUrl(JOPLIN_ROOT, name), auth);
    if (Buffer.from(r.body).toString("utf8").includes(marker)) return name;
  }
  return null;
}
// Polls the server every 0.5 s up to a deadline. Returns the ms from start until the marker is visible, or null.
async function pollUntilVisible(marker, startMs, timeoutMs) {
  while (Date.now() - startMs < timeoutMs) {
    if (await fileWithMarker(marker)) return Date.now() - startMs;
    await sleep(500);
  }
  return null;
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
  await sleep(1500);
}

async function createNote(n, label) {
  await ensureMain(label);
  await (await driver.$('android=new UiSelector().description("Add new")')).click();
  await sleep(1500);
  await (await driver.$('android=new UiSelector().description("New note")')).click();
  await sleep(3000);
  await dismissGeolocationPrompt(label);
  const edits = await driver.$$('android=new UiSelector().className("android.widget.EditText")');
  if (edits.length < 2) throw new Error(`createNote ${label}: editor fields not found`);
  await edits[0].setValue(n.title);
  try { if (await driver.isKeyboardShown()) await driver.hideKeyboard(); } catch {}
  await edits[1].setValue(n.body);
  try { if (await driver.isKeyboardShown()) await driver.hideKeyboard(); } catch {}
  await driver.back();
  await sleep(2500);
  const list = await ensureMain(`${label}-after-save`);
  if (!list.includes(n.title)) throw new Error(`createNote ${label}: title not on list`);
  note(`createNote ${label}: saved, on list`);
}

async function openDrawer(label) {
  await ensureMain(label);
  await (await driver.$('android=new UiSelector().description("Sidebar")')).click();
  await sleep(2000);
  const src = await ev.capture(`${label}-drawer`, await driver.getPageSource());
  const m = src.match(/content-desc="1\. Welcome to Joplin!"[^>]*bounds="\[(\d+),/);
  const x = m ? Number(m[1]) : null;
  if (x === null || x < 100) throw new Error(`openDrawer ${label}: not confirmed x=${String(x)}`);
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
  await step("S2 offline note D (airplane ON), server must not have it", async () => {
    airplane(true);
    await sleep(2000);
    await createNote(D, "noteD");
    const seenWhileOffline = await pollUntilVisible(D.body, Date.now(), 20000);
    note(`S2 D visible on server while offline: ${seenWhileOffline === null ? "no (expected)" : `YES at ${seenWhileOffline}ms`}`);
    save("s2-offline-capture.txt", `server visible while offline: ${seenWhileOffline === null ? "no" : "yes"}\n`);
  });

  await step("S3 reconnect and sync; time-to-visible", async () => {
    airplane(false);
    await sleep(4000);
    const t = await tapSynchronize("sync-d");
    const ms = await pollUntilVisible(D.body, t, 150000);
    note(`S3 D time-to-visible after tap: ${ms}ms`);
    save("s3-logcat.txt", scrubbedLogcat());
  });

  await step("S4 offline note E, then mid-sync cut, retry", async () => {
    airplane(true);
    await sleep(2000);
    await createNote(E, "noteE");
    airplane(false);
    await sleep(4000);
    const t = await tapSynchronize("cut-e");
    await sleep(300);
    airplane(true);
    note("S4 cut enabled 0.3 s after the tap");
    await sleep(30000);
    airplane(false);
    note("S4 cut restored after 30 s");
    const auto = await pollUntilVisible(E.body, Date.now(), 90000);
    note(`S4 E visible without manual retry within 90 s: ${auto === null ? "no" : `yes at ${auto}ms`}`);
    save("s4-logcat-cut.txt", scrubbedLogcat());
    const t2 = await tapSynchronize("retry-e");
    const ms = await pollUntilVisible(E.body, t2, 150000);
    note(`S4 E time-to-visible after manual retry: ${ms}ms`);
    save("s4-logcat-retry.txt", scrubbedLogcat());
  });

  await step("S5 proxy 503 and 429 against the real app", async () => {
    await openDrawer("to-config");
    await (await driver.$('android=new UiSelector().description("Configuration")')).click();
    await sleep(2000);
    await (await driver.$('android=new UiSelector().description("Synchronization, Sync, encryption, proxy")')).click();
    await sleep(2000);
    await selectWebDav(driver, ev);
    await fillWebDavSettings(driver, ev, PROXY_URL, OWNER_USER, secrets.ownerPassword);
    await saveAndVerify(driver, ev, PROXY_URL, OWNER_USER);
    for (const mode of ["503", "429"]) {
      proxy.mode = mode;
      host(["logcat", "-c"]);
      const t = await tapSynchronize(`sync-${mode}`);
      await sleep(40000);
      await ev.capture(`status-${mode}`, await driver.getPageSource());
      save(`s5-logcat-${mode}.txt`, scrubbedLogcat());
      note(`S5 mode=${mode}: proxy log now ${proxy.log.length} lines, elapsed ${Date.now() - t}ms`);
    }
    proxy.mode = "pass";
    const t3 = await tapSynchronize("sync-pass");
    const ms = await pollUntilVisible(D.body, t3, 120000);
    note(`S5 recovery after pass: D visible ms=${ms}`);
    save("s5-proxy-log.txt", proxy.log.join("\n") + "\n");
  });
} finally {
  airplane(false);
  note("airplane restored in finally");
}

await step("S6 close session", async () => { if (driver) await driver.deleteSession(); });
proxyServer.close();

await step("S7 SQLite read (raw file stays outside artifacts)", async () => {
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
    save("s7-sqlite-report.json", JSON.stringify({ counts, probeNotes }, null, 2));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

save("s8-logcat-final.txt", scrubbedLogcat());
note("round5 done");
