// PROBE ONLY (never merged). Round 4 for Lane 4.
// Round 3 facts: the first note creation shows a one-time "Save geolocation?" dialog (buttons content-desc "No"/"Yes");
// a mid-sync airplane cut produced "Network request failed" about 21 s after the cut and then "Sync: finished" with no
// on-screen error. Round 4 adds: the dialog is dismissed by "No"; a 1 s server timeline around the cut (new .md names
// with first-seen times); the Joplin sync status screen after the cut; and a reverse-proxy probe for 200/503/429 with and
// without a Host rewrite (Nextcloud trusted-domain check). The proxy is probe-only and listens on 127.0.0.1:18080.
import { mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import http from "node:http";
import { remote } from "webdriverio";
import { readHarnessSecrets } from "../dist/src/fixtures/harness-secrets.js";
import { Evidence } from "../dist/src/fixtures/evidence.js";
import { selectWebDav, fillWebDavSettings, saveAndVerify, JOPLIN_WEBDAV_URL_FROM_EMULATOR } from "../dist/src/page-objects/joplin/webdav-settings.page.js";
import { basicAuthorization, ownerFilesBase, davUrl, propfindDepth1, OWNER_USER } from "../dist/src/oracles/webdav.js";
import { APPIUM, JOPLIN_APP, sessionCapabilities } from "../dist/wdio.conf.js";

const ROOT = process.cwd();
const ART = join(ROOT, "artifacts", "lane4-probe", "round4");
mkdirSync(ART, { recursive: true });
const ev = new Evidence(join(ART, "ui"));
const note = (line) => appendFileSync(join(ART, "notes.txt"), `${new Date().toISOString()} ${line}\n`);
const save = (name, text) => writeFileSync(join(ART, name), text, "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const suffix = randomBytes(4).toString("hex");
const TITLE = `l4-probe-c-${suffix}`;
const BODY = `l4 probe body c ${suffix}`;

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
const JOPLIN_ROOT = davUrl(ownerFilesBase("http://127.0.0.1:8080"), "Joplin");

let driver;

async function dismissGeolocationPrompt(label) {
  const src = await driver.getPageSource();
  if (!src.includes('content-desc="No"') || !src.includes("Save geolocation?")) return false;
  await ev.capture(`${label}-geo-prompt`, src);
  await (await driver.$('android=new UiSelector().description("No")')).click();
  note(`${label}: geolocation prompt dismissed with No`);
  await sleep(1500);
  return true;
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

async function createNote(title, body, label) {
  await ensureMain(label);
  await (await driver.$('android=new UiSelector().description("Add new")')).click();
  await sleep(1500);
  await (await driver.$('android=new UiSelector().description("New note")')).click();
  await sleep(3000);
  await dismissGeolocationPrompt(label);
  await ev.capture(`${label}-editor`, await driver.getPageSource());
  const edits = await driver.$$('android=new UiSelector().className("android.widget.EditText")');
  note(`createNote ${label}: EditText=${edits.length}`);
  if (edits.length < 2) throw new Error(`createNote ${label}: editor fields not found`);
  await edits[0].setValue(title);
  try { if (await driver.isKeyboardShown()) await driver.hideKeyboard(); } catch {}
  await edits[1].setValue(body);
  try { if (await driver.isKeyboardShown()) await driver.hideKeyboard(); } catch {}
  await driver.back();
  await sleep(2500);
  const list = await ensureMain(`${label}-after-save`);
  if (!list.includes(title)) throw new Error(`createNote ${label}: title not on list`);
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

// Server timeline: lists the .md names every second and records when each new name first appears.
async function serverNames() {
  const listing = await propfindDepth1(JOPLIN_ROOT, auth);
  const body = Buffer.from(listing.body).toString("utf8");
  return { status: listing.status, names: [...body.matchAll(/<d:href>([^<]+\.md)<\/d:href>/g)].map((m) => decodeURIComponent(m[1]).split("/").pop()) };
}

// ---- reverse proxy (probe only). Pass-through, a 503/429 mode, and an optional Host rewrite. ----
const proxy = { mode: "pass", rewriteHost: false, log: [] };
const proxyServer = http.createServer((req, res) => {
  const status = proxy.mode === "503" ? 503 : proxy.mode === "429" ? 429 : null;
  if (status !== null) {
    const headers = { "Content-Type": "text/plain" };
    if (status === 429) headers["Retry-After"] = "30";
    res.writeHead(status, headers);
    res.end("probe-injected\n");
    proxy.log.push(`${new Date().toISOString()} ${req.method} ${req.url} -> injected ${status}`);
    return;
  }
  const headers = { ...req.headers };
  if (proxy.rewriteHost) headers.host = "127.0.0.1:8080";
  const up = http.request({ host: "127.0.0.1", port: 8080, path: req.url, method: req.method, headers }, (ures) => {
    res.writeHead(ures.statusCode ?? 502, ures.headers);
    ures.pipe(res);
    proxy.log.push(`${new Date().toISOString()} ${req.method} ${req.url} host=${headers.host} -> ${ures.statusCode}`);
  });
  up.on("error", (e) => { res.writeHead(502); res.end(); proxy.log.push(`upstream error ${e.message}`); });
  req.pipe(up);
});
await new Promise((r) => proxyServer.listen(18080, "127.0.0.1", r));

const guestGet = (hostHeader, port) =>
  sh(`printf 'GET /status.php HTTP/1.0\\r\\nHost: ${hostHeader}\\r\\n\\r\\n' | nc -w 8 10.0.2.2 ${port}; echo EXIT=$?`, 25000).out.split("\n").slice(0, 4).join(" | ");

await step("S0 proxy matrix (guest GET through 10.0.2.2:18080)", async () => {
  const out = [];
  for (const [mode, rw, hostHeader] of [
    ["pass", false, "10.0.2.2:18080"],
    ["pass", false, "10.0.2.2"],
    ["pass", true, "10.0.2.2:18080"],
    ["503", false, "10.0.2.2"],
    ["429", false, "10.0.2.2"],
  ]) {
    proxy.mode = mode; proxy.rewriteHost = rw;
    await sleep(500);
    out.push(`mode=${mode} rewriteHost=${rw} hostHeader=${hostHeader} -> ${guestGet(hostHeader, 18080)}`);
  }
  proxy.mode = "pass"; proxy.rewriteHost = false;
  save("s0-proxy-matrix.txt", out.join("\n") + "\nproxy log:\n" + proxy.log.join("\n") + "\n");
});

let timelineDone = false;
await step("S1 session + WebDAV (route through the proxy is NOT used here)", async () => {
  driver = await remote({
    hostname: APPIUM.hostname, port: APPIUM.port, path: APPIUM.path, logLevel: "warn",
    capabilities: { ...sessionCapabilities(JOPLIN_APP), "appium:newCommandTimeout": 600 },
  });
  await selectWebDav(driver, ev);
  await fillWebDavSettings(driver, ev, JOPLIN_WEBDAV_URL_FROM_EMULATOR, OWNER_USER, secrets.ownerPassword);
  await saveAndVerify(driver, ev, JOPLIN_WEBDAV_URL_FROM_EMULATOR, OWNER_USER);
});

await step("S2 note C through the UI (geolocation prompt handled)", () => createNote(TITLE, BODY, "noteC"));

await step("S3 mid-sync cut with 1 s server timeline and sync status screen", async () => {
  const before = await serverNames();
  const known = new Set(before.names);
  note(`S3 server before: status=${before.status} md=${before.names.length}`);
  await openDrawer("cut");
  host(["logcat", "-c"]);
  const timeline = [];
  const t0 = Date.now();
  await (await driver.$('android=new UiSelector().description("Synchronize")')).click();
  let cutAt = null, restoreAt = null, appearAt = null;
  try {
    await sleep(1000);
    cutAt = Date.now() - t0;
    sh("cmd connectivity airplane-mode enable");
    while (Date.now() - t0 < 30000) {
      const s = await serverNames();
      for (const n of s.names) if (!known.has(n)) { known.add(n); timeline.push({ ms: Date.now() - t0, name: n, during: "cut" }); }
      await sleep(1000);
    }
  } finally {
    restoreAt = Date.now() - t0;
    sh("cmd connectivity airplane-mode disable");
  }
  while (Date.now() - t0 < 150000) {
    const s = await serverNames();
    for (const n of s.names) if (!known.has(n)) { known.add(n); timeline.push({ ms: Date.now() - t0, name: n, during: "after-restore" }); }
    if (timeline.some((e) => e.during === "after-restore")) { appearAt = Date.now() - t0; break; }
    await sleep(1000);
  }
  timelineDone = true;
  save("s3-timeline.json", JSON.stringify({ cutAtMs: cutAt, restoreAtMs: restoreAt, firstAfterRestoreMs: appearAt, timeline }, null, 2));
  save("s3-logcat.txt", scrubbedLogcat());
  note(`S3 cut=${cutAt} restore=${restoreAt} appear=${appearAt} events=${timeline.length}`);
  // Sync status screen after the cut: drawer -> Configuration -> "Tools, Logs, profiles, sync status".
  await openDrawer("status");
  await (await driver.$('android=new UiSelector().description("Configuration")')).click();
  await sleep(2000);
  await (await driver.$('android=new UiSelector().description("Tools, Logs, profiles, sync status")')).click();
  await sleep(2000);
  await ev.capture("sync-status-screen", await driver.getPageSource());
});

await step("S4 close session", async () => { if (driver) await driver.deleteSession(); });
proxyServer.close();
note(`round4 done timelineDone=${timelineDone}`);
save("s9-logcat-final.txt", host(["logcat", "-d"]).out.split("\n").filter((l) => !/password|token|secret|authorization/i.test(l)).join("\n"));
