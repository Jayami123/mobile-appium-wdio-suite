// PROBE ONLY (never merged). Round 7 for Lane 4: three gates in one run.
//  G-DUP  a note created online, synced; the full server listing (id, type, title, updated_time, size) is saved and
//         every file carrying the marker is saved, to explain round 6's D-files=2 (one local note).
//  G-CUT  two separate cut observations, each on its own offline note: cut 1.1 s after the tap (round 4 timing), then
//         cut 0.3 s after the tap (round 5 timing). Each records its own outcome, time-to-visible and scheduled starts.
//  G4     two-writer conflict: note J synced; device edits J's body offline; the server copy of J is changed by a PUT
//         (updated_time bumped); both sync; the UI and the server are dumped; both markers are searched for.
// Probe-only parsing (the probe branch has no lane code). Configuration is reached from the main screen by content-desc.
import { mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { remote } from "webdriverio";
import { readHarnessSecrets } from "../dist/src/fixtures/harness-secrets.js";
import { Evidence } from "../dist/src/fixtures/evidence.js";
import { fillWebDavSettings, saveAndVerify, JOPLIN_WEBDAV_URL_FROM_EMULATOR } from "../dist/src/page-objects/joplin/webdav-settings.page.js";
import { basicAuthorization, ownerFilesBase, davUrl, propfindDepth1, get, put, OWNER_USER } from "../dist/src/oracles/webdav.js";
import { APPIUM, JOPLIN_APP, sessionCapabilities } from "../dist/wdio.conf.js";

const ROOT = process.cwd();
const ART = join(ROOT, "artifacts", "lane4-probe", "round7");
mkdirSync(ART, { recursive: true });
const ev = new Evidence(join(ART, "ui"));
const note = (line) => appendFileSync(join(ART, "notes.txt"), `${new Date().toISOString()} ${line}\n`);
const save = (name, text) => writeFileSync(join(ART, name), text, "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const suffix = randomBytes(4).toString("hex");
const mk = (tag) => ({ title: `l4-probe-${tag}-${suffix}`, body: `l4 probe body ${tag} ${suffix}` });
const G = mk("g");
const H = mk("h");
const I = mk("i");
const J = mk("j");
const DEV_MARK = `dev-${suffix}`;
const SRV_MARK = `srv-${suffix}`;

function sh(cmd, timeout = 30000) {
  try { return { ok: true, out: execFileSync("adb", ["shell", cmd], { encoding: "utf8", timeout }) }; }
  catch (e) { return { ok: false, out: String(e.stdout ?? "") + String(e.stderr ?? "") }; }
}
function host(args, timeout = 60000) {
  try { return { ok: true, out: execFileSync("adb", args, { encoding: "utf8", timeout, maxBuffer: 256 * 1024 * 1024 }) }; }
  catch (e) { return { ok: false, out: String(e.stdout ?? "") + String(e.stderr ?? "") }; }
}
const logcatNow = () => host(["logcat", "-d"]).out;
const scrub = (t) => t.split("\n").filter((l) => !/password|token|secret|authorization/i.test(l)).join("\n");
const airplane = (on) => sh(`cmd connectivity airplane-mode ${on ? "enable" : "disable"}`);

const secrets = readHarnessSecrets(ROOT);
const auth = basicAuthorization(OWNER_USER, secrets.ownerPassword);
const ROOT_URL = davUrl(ownerFilesBase("http://127.0.0.1:8080"), "Joplin");

// Probe-only item parse: id, type_, title (first line), updated_time, and the body (text between title and metadata).
function parseItem(name, text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const meta = {};
  for (const l of lines) {
    const m = /^([a-z_]+): ?(.*)$/.exec(l);
    if (m) meta[m[1]] = m[2].trim();
  }
  return { file: name, id: meta.id ?? null, type: meta.type_ ?? null, updated: meta.updated_time ?? null, title: lines[0] ?? "", bytes: text.length };
}
async function listing() {
  const r = await propfindDepth1(ROOT_URL, auth);
  const body = Buffer.from(r.body).toString("utf8");
  const names = [...body.matchAll(/<d:href>([^<]+\.md)<\/d:href>/g)].map((m) => decodeURIComponent(m[1]).split("/").pop());
  const items = [];
  for (const n of names) {
    const g = await get(davUrl(ROOT_URL, n), auth);
    const text = Buffer.from(g.body).toString("utf8");
    items.push({ ...parseItem(n, text), text });
  }
  return items;
}
const withMarker = (items, marker) => items.filter((i) => i.text.includes(marker));

async function pollMarker(marker, startMs, timeoutMs) {
  while (Date.now() - startMs < timeoutMs) {
    if (withMarker(await listing(), marker).length > 0) return Date.now() - startMs;
    await sleep(500);
  }
  return null;
}

async function waitOutcome(timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const log = logcatNow();
    if (/Sync: finished/.test(log)) return { outcome: /Network request failed/.test(log) ? "finished-after-network-error" : "finished", ms: Date.now() - start, scheduledStarts: (log.match(/Starting scheduled sync/g) ?? []).length };
    await sleep(1000);
  }
  return { outcome: "timeout", ms: timeoutMs };
}

let driver;
async function ensureMain(label) {
  for (let i = 0; i < 6; i++) {
    const src = await driver.getPageSource();
    if (src.includes('content-desc="Add new"')) return src;
    await ev.capture(`nav-${label}-${i}`, src);
    await driver.back();
    await sleep(1500);
  }
  throw new Error(`ensureMain ${label}`);
}
async function dismissGeo(label) {
  const src = await driver.getPageSource();
  if (!src.includes("Save geolocation?")) return;
  await ev.capture(`${label}-geo`, src);
  await (await driver.$('android=new UiSelector().description("No")')).click();
  await sleep(1000);
}
async function createNote(n, label) {
  await ensureMain(label);
  await (await driver.$('android=new UiSelector().description("Add new")')).click();
  await sleep(1500);
  await (await driver.$('android=new UiSelector().description("New note")')).click();
  await sleep(2000);
  await dismissGeo(label);
  let edits = [];
  for (let t = 0; t < 20; t++) {
    edits = await driver.$$('android=new UiSelector().className("android.widget.EditText")');
    if (edits.length >= 2) break;
    await sleep(1000);
  }
  if (edits.length < 2) throw new Error(`createNote ${label}: no fields`);
  await edits[0].setValue(n.title);
  try { if (await driver.isKeyboardShown()) await driver.hideKeyboard(); } catch {}
  await edits[1].setValue(n.body);
  try { if (await driver.isKeyboardShown()) await driver.hideKeyboard(); } catch {}
  await driver.back();
  await sleep(2500);
  await ensureMain(`${label}-saved`);
}
async function openDrawer(label) {
  await ensureMain(label);
  await (await driver.$('android=new UiSelector().description("Sidebar")')).click();
  await sleep(2000);
  const src = await ev.capture(`${label}-drawer`, await driver.getPageSource());
  const m = /content-desc="1\. Welcome to Joplin!"[^>]*bounds="\[(\d+),/.exec(src);
  if (m === null || Number(m[1]) < 100) throw new Error(`drawer ${label} not confirmed`);
}
async function tapSync(label) {
  await openDrawer(label);
  host(["logcat", "-c"]);
  const t = Date.now();
  await (await driver.$('android=new UiSelector().description("Synchronize")')).click();
  return t;
}

// Settings from the main screen: drawer, Configuration, Synchronization, then the WebDAV target (Lane 0 labels).
async function configureWebDav() {
  await openDrawer("settings");
  await (await driver.$('android=new UiSelector().description("Configuration")')).click();
  await sleep(2000);
  await ev.capture("settings-config", await driver.getPageSource());
  await (await driver.$('android=new UiSelector().description("Synchronization, Sync, encryption, proxy")')).click();
  await sleep(2000);
  await ev.capture("settings-sync", await driver.getPageSource());
  await (await driver.$('android=new UiSelector().className("android.widget.TextView").text("(None)")')).click();
  await sleep(1000);
  await (await driver.$('android=new UiSelector().className("android.widget.TextView").text("WebDAV")')).click();
  await sleep(2000);
  await fillWebDavSettings(driver, ev, JOPLIN_WEBDAV_URL_FROM_EMULATOR, OWNER_USER, secrets.ownerPassword);
  await saveAndVerify(driver, ev, JOPLIN_WEBDAV_URL_FROM_EMULATOR, OWNER_USER);
}

const stepOk = {};
async function step(label, fn) {
  note(`STEP ${label} begin`);
  try { const r = await fn(); note(`STEP ${label} ok`); stepOk[label] = true; return r; }
  catch (e) { note(`STEP ${label} FAILED: ${e?.message ?? e}`); stepOk[label] = false; return undefined; }
}

await step("S0 session + WebDAV from main", async () => {
  driver = await remote({ hostname: APPIUM.hostname, port: APPIUM.port, path: APPIUM.path, logLevel: "warn", capabilities: { ...sessionCapabilities(JOPLIN_APP), "appium:newCommandTimeout": 900 } });
  await configureWebDav();
});

// G-DUP: online note G, synced; listing saved in full.
await step("G-DUP note G online, sync, full listing", async () => {
  await createNote(G, "G");
  const t = await tapSync("G");
  const first = await pollMarker(G.body, t, 180000);
  const outcome = await waitOutcome(60000);
  const items = await listing();
  const hits = withMarker(items, G.body);
  note(`G-DUP first-visible=${first}ms outcome=${JSON.stringify(outcome)} files-with-marker=${hits.length} total-md=${items.length}`);
  save("gdup-listing.json", JSON.stringify(items.map(({ text, ...rest }) => rest), null, 2));
  for (const h of hits) save(`gdup-hit-${h.file}`, h.text);
});

// G-CUT (1.1 s): offline note H, reconnect, sync, cut 1.1 s after the tap, restore after the outcome.
await step("G-CUT 1.1 s note H", async () => {
  airplane(true); await sleep(2000);
  await createNote(H, "H");
  note(`G-CUT-1.1 H on server offline: ${withMarker(await listing(), H.body).length}`);
  airplane(false); await sleep(4000);
  const t = await tapSync("H");
  await sleep(1100);
  airplane(true);
  note("G-CUT-1.1 cut at 1.1 s");
  let outcome;
  try { outcome = await waitOutcome(60000); }
  finally { airplane(false); note("G-CUT-1.1 restored"); }
  const visible = await pollMarker(H.body, Date.now(), 120000);
  note(`G-CUT-1.1 outcome=${JSON.stringify(outcome)} visible-after-restore=${visible}ms files=${withMarker(await listing(), H.body).length}`);
  save("gcut-1.1-logcat.txt", scrub(logcatNow()));
});

// G-CUT (0.3 s): offline note I, same protocol, cut 0.3 s after the tap.
await step("G-CUT 0.3 s note I", async () => {
  airplane(true); await sleep(2000);
  await createNote(I, "I");
  airplane(false); await sleep(4000);
  const t = await tapSync("I");
  await sleep(300);
  airplane(true);
  note("G-CUT-0.3 cut at 0.3 s");
  let outcome;
  try { outcome = await waitOutcome(60000); }
  finally { airplane(false); note("G-CUT-0.3 restored"); }
  const visible = await pollMarker(I.body, Date.now(), 120000);
  note(`G-CUT-0.3 outcome=${JSON.stringify(outcome)} visible-after-restore=${visible}ms files=${withMarker(await listing(), I.body).length}`);
  save("gcut-0.3-logcat.txt", scrub(logcatNow()));
});

// G4: J online and synced; device edit offline; server PUT; sync; dump and search both markers.
await step("G4 J synced, then device edit offline and server PUT", async () => {
  await createNote(J, "J");
  const t = await tapSync("J");
  await pollMarker(J.body, t, 180000);
  await waitOutcome(60000);
  // Device edit, offline: open J from the list, set the body field to include the device marker.
  airplane(true); await sleep(2000);
  await ensureMain("J-edit");
  await (await driver.$(`android=new UiSelector().descriptionContains("${J.title}")`)).click();
  await sleep(2500);
  await ev.capture("J-editor-open", await driver.getPageSource());
  const fields = await driver.$$('android=new UiSelector().className("android.widget.EditText")');
  note(`G4 J editor EditText=${fields.length}`);
  if (fields.length >= 2) {
    await fields[1].setValue(`${J.body} ${DEV_MARK}`);
    try { if (await driver.isKeyboardShown()) await driver.hideKeyboard(); } catch {}
  }
  await driver.back();
  await sleep(2500);
  await ensureMain("J-after-device-edit");
  // Server-side change: GET the J file, change its body line to include the server marker, bump updated_time, PUT back.
  const items = await listing();
  const jFile = items.find((i) => i.text.includes(J.body));
  if (jFile === undefined) throw new Error("G4: J file not found on the server");
  const bumped = new Date().toISOString();
  const newText = jFile.text
    .replace(J.body, `${J.body} ${SRV_MARK}`)
    .replace(/^updated_time: .*$/m, `updated_time: ${bumped}`)
    .replace(/^user_updated_time: .*$/m, `user_updated_time: ${bumped}`);
  const w = await put(davUrl(ROOT_URL, jFile.file), auth, Buffer.from(newText, "utf8"));
  const again = await get(davUrl(ROOT_URL, jFile.file), auth);
  note(`G4 server PUT status=${w.status}; GET after PUT has srv marker: ${Buffer.from(again.body).toString("utf8").includes(SRV_MARK)}`);
  save("g4-server-before.txt", jFile.text);
  save("g4-server-after.txt", newText);
  airplane(false); await sleep(4000);
  const t2 = await tapSync("J-conflict");
  const outcome = await waitOutcome(120000);
  await sleep(3000);
  await ev.capture("J-after-conflict-sync", await driver.getPageSource());
  const after = await listing();
  const devHits = after.filter((i) => i.text.includes(DEV_MARK)).map((i) => ({ file: i.file, title: i.title, type: i.type, updated: i.updated }));
  const srvHits = after.filter((i) => i.text.includes(SRV_MARK)).map((i) => ({ file: i.file, title: i.title, type: i.type, updated: i.updated }));
  note(`G4 outcome=${JSON.stringify(outcome)} tapped=${t2} dev-files=${JSON.stringify(devHits)} srv-files=${JSON.stringify(srvHits)}`);
  save("g4-listing-after.json", JSON.stringify(after.map(({ text, ...r }) => r), null, 2));
  for (const i of after.filter((x) => x.text.includes(J.body))) save(`g4-hit-${i.file}`, i.text);
});

await step("close session", async () => { if (driver) await driver.deleteSession(); });
airplane(false);
note(`round7 done stepOk=${JSON.stringify(stepOk)}`);
save("s9-logcat-final.txt", scrub(logcatNow()));
