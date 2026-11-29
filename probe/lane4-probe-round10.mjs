// PROBE ONLY (never merged). Round 10 for Lane 4 (the last probe run): three gates in one run.
//  G-THROTTLE  SYNC-003: a note with an 8 KB body is synced with the emulator's gsm speed profile (host console command
//              `adb emu network speed gsm`), restored to `full` in finally. Observed: completion (terminal state), the
//              server body equals the local body (SHA-256), and exactly one type_ 1 item carries the marker.
//  G-BATCH     SYNC-008: offline batch: note B1 created, note B2 created, B1 edited, B2 deleted through the UI when the
//              delete path is reachable (dumped at every step; otherwise recorded as a gap). Then reconnect and sync.
//              Observed: the server's type_ 1 set for the batch markers matches the queued sequence, and B2 does not return.
//  G-DOZE      SYNC-009: note N created offline; reconnect; `cmd deviceidle force-idle` (deep, after `enable deep`) for 60 s;
//              unforce; the app is relaunched with `am start`; the server is polled for N with a deadline. Deep idle state
//              is read before and after with `dumpsys deviceidle get deep`.
// Round 9 finding carried forward: the revision item (type_ 13) is not a note; every count here filters type_ 1.
import { mkdirSync, writeFileSync, appendFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { remote } from "webdriverio";
import { readHarnessSecrets } from "../dist/src/fixtures/harness-secrets.js";
import { Evidence } from "../dist/src/fixtures/evidence.js";
import { selectWebDav, fillWebDavSettings, saveAndVerify, JOPLIN_WEBDAV_URL_FROM_EMULATOR } from "../dist/src/page-objects/joplin/webdav-settings.page.js";
import { basicAuthorization, ownerFilesBase, davUrl, propfindDepth1, get, put, remove, OWNER_USER } from "../dist/src/oracles/webdav.js";
import { APPIUM, JOPLIN_APP, sessionCapabilities } from "../dist/wdio.conf.js";

const ROOT = process.cwd();
const ART = join(ROOT, "artifacts", "lane4-probe", "round10");
mkdirSync(ART, { recursive: true });
const ev = new Evidence(join(ART, "ui"));
const note = (line) => appendFileSync(join(ART, "notes.txt"), `${new Date().toISOString()} ${line}\n`);
const save = (name, text) => writeFileSync(join(ART, name), text, "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const suffix = randomBytes(4).toString("hex");
const mk = (tag) => ({ title: `l4-probe-${tag}-${suffix}`, body: `l4 probe body ${tag} ${suffix}` });
const TH = { title: `l4-probe-th-${suffix}`, body: `l4 throttle ${suffix} ` + "x".repeat(8 * 1024) };
const B1 = mk("b1");
const B2 = mk("b2");
const N = mk("n");
const B1_EDIT = `b1edit-${suffix}`;

function sh(cmd, timeout = 30000) {
  try { return { ok: true, out: execFileSync("adb", ["shell", cmd], { encoding: "utf8", timeout }) }; }
  catch (e) { return { ok: false, out: String(e.stdout ?? "") + String(e.stderr ?? "") }; }
}
function host(args, timeout = 90000) {
  try { return { ok: true, out: execFileSync("adb", args, { encoding: "utf8", timeout, maxBuffer: 256 * 1024 * 1024 }) }; }
  catch (e) { return { ok: false, out: String(e.stdout ?? "") + String(e.stderr ?? "") }; }
}
const logcatNow = () => host(["logcat", "-d"]).out;
const scrub = (t) => t.split("\n").filter((l) => !/password|token|secret|authorization/i.test(l)).join("\n");
const airplane = (on) => sh(`cmd connectivity airplane-mode ${on ? "enable" : "disable"}`);
const sha256 = (s) => createHash("sha256").update(s, "utf8").digest("hex");

const secrets = readHarnessSecrets(ROOT);
const auth = basicAuthorization(OWNER_USER, secrets.ownerPassword);
const ROOT_URL = davUrl(ownerFilesBase("http://127.0.0.1:8080"), "Joplin");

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
const notesWith = (items, marker) => items.filter((i) => i.type === "1" && i.text.includes(marker));
async function pollNote(marker, startMs, timeoutMs) {
  while (Date.now() - startMs < timeoutMs) {
    if (notesWith(await listing(), marker).length > 0) return Date.now() - startMs;
    await sleep(500);
  }
  return null;
}
async function waitOutcome(timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const log = logcatNow();
    if (/Sync: finished/.test(log)) return { outcome: /Network request failed/.test(log) ? "finished-after-network-error" : "finished", ms: Date.now() - start };
    await sleep(1000);
  }
  return { outcome: "timeout", ms: timeoutMs };
}

let driver;
async function waitForMain(label, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const src = await driver.getPageSource();
    if (src.includes('content-desc="Add new"')) { note(`waitForMain ${label}: after ${String(Date.now() - start)} ms`); return src; }
    await sleep(3000);
  }
  throw new Error(`waitForMain ${label}`);
}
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
async function editTitle(title, marker, label) {
  await ensureMain(label);
  await (await driver.$(`android=new UiSelector().descriptionContains("${title}")`)).click();
  await sleep(2500);
  await ev.capture(`${label}-editor`, await driver.getPageSource());
  const edits = await driver.$$('android=new UiSelector().className("android.widget.EditText")');
  note(`editTitle ${label}: EditText=${edits.length}`);
  if (edits.length >= 1) {
    await edits[0].setValue(`${title} ${marker}`);
    try { if (await driver.isKeyboardShown()) await driver.hideKeyboard(); } catch {}
  }
  await driver.back();
  await sleep(2500);
  await ensureMain(`${label}-back`);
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
  const idleStart = Date.now();
  while (Date.now() - idleStart < 120000) {
    const s = await driver.getPageSource();
    if (s.includes('content-desc="Synchronize"') && !s.includes('content-desc="Cancel"')) break;
    await sleep(2000);
  }
  host(["logcat", "-c"]);
  const t = Date.now();
  await (await driver.$('android=new UiSelector().description("Synchronize")')).click();
  return t;
}

const stepOk = {};
async function step(label, fn) {
  note(`STEP ${label} begin`);
  try { const r = await fn(); note(`STEP ${label} ok`); stepOk[label] = true; return r; }
  catch (e) { note(`STEP ${label} FAILED: ${e?.message ?? e}`); stepOk[label] = false; return undefined; }
}

await step("S0 session, cold-start wait, WebDAV (Lane 0 helper)", async () => {
  driver = await remote({ hostname: APPIUM.hostname, port: APPIUM.port, path: APPIUM.path, logLevel: "warn", capabilities: { ...sessionCapabilities(JOPLIN_APP), "appium:newCommandTimeout": 900 } });
  await waitForMain("cold-start", 120000);
  await selectWebDav(driver, ev);
  await fillWebDavSettings(driver, ev, JOPLIN_WEBDAV_URL_FROM_EMULATOR, OWNER_USER, secrets.ownerPassword);
  await saveAndVerify(driver, ev, JOPLIN_WEBDAV_URL_FROM_EMULATOR, OWNER_USER);
});

// G4: J synced; device edit of the title offline; server PUT changes the body; sync; both markers searched (type_ 1 only).
await step("G4 J synced, device title edit offline, server PUT, sync", async () => {
  await createNote(J, "J");
  const t = await tapSync("J");
  await pollNote(J.body, t, 180000);
  await waitOutcome(90000);
  airplane(true); await sleep(2000);
  await editTitle(J.title, DEV, "J-device");
  const items = await listing();
  const jFile = items.find((i) => i.type === "1" && i.title === J.title);
  if (jFile === undefined) throw new Error("G4: J note file not found on the server");
  const bumped = new Date().toISOString();
  const newText = jFile.text
    .replace(J.body, `${J.body} ${SRV}`)
    .replace(/^updated_time: .*$/m, `updated_time: ${bumped}`)
    .replace(/^user_updated_time: .*$/m, `user_updated_time: ${bumped}`);
  const w = await put(davUrl(ROOT_URL, jFile.file), auth, Buffer.from(newText, "utf8"));
  const again = await get(davUrl(ROOT_URL, jFile.file), auth);
  note(`G4 server PUT status=${String(w.status)}; GET after PUT has srv marker: ${Buffer.from(again.body).toString("utf8").includes(SRV)}`);
  airplane(false); await sleep(4000);
  const t2 = await tapSync("J-conflict");
  const outcome = await waitOutcome(120000);
  await sleep(3000);
  await ev.capture("J-after-conflict-sync", await driver.getPageSource());
  const after = await listing();
  const dev = notesWith(after, DEV).map((i) => ({ file: i.file, title: i.title, updated: i.updated }));
  const srv = notesWith(after, SRV).map((i) => ({ file: i.file, title: i.title, updated: i.updated }));
  note(`G4 outcome=${JSON.stringify(outcome)} tapped=${String(t2)} dev-notes=${JSON.stringify(dev)} srv-notes=${JSON.stringify(srv)}`);
  save("g4-listing-after.json", JSON.stringify(after.map(({ text, ...r }) => r), null, 2));
});

// G-DEL: Q synced; device title edit offline; server DELETE of Q's note item; sync; observe local survival and return.
await step("G-DEL Q synced, offline device title edit, server delete, sync", async () => {
  await createNote(Q, "Q");
  const t = await tapSync("Q");
  await pollNote(Q.body, t, 180000);
  await waitOutcome(90000);
  airplane(true); await sleep(2000);
  await editTitle(Q.title, QDEV, "Q-device");
  const items = await listing();
  const qFile = items.find((i) => i.type === "1" && i.title === Q.title);
  if (qFile === undefined) throw new Error("G-DEL: Q note file not found on the server");
  const del = await remove(davUrl(ROOT_URL, qFile.file), auth);
  note(`G-DEL server DELETE ${qFile.file} status=${String(del.status)}`);
  airplane(false); await sleep(4000);
  const t2 = await tapSync("Q-after-delete");
  const outcome = await waitOutcome(120000);
  await sleep(3000);
  const screen = await driver.getPageSource();
  const after = await listing();
  note(`G-DEL outcome=${JSON.stringify(outcome)} tapped=${String(t2)} local-title-on-screen=${screen.includes(Q.title)} local-edit-on-screen=${screen.includes(QDEV)} server-type1-with-Q=${notesWith(after, Q.body).length} server-type1-with-QDEV=${notesWith(after, QDEV).length}`);
  await ev.capture("Q-after-delete-sync", screen);
});

// G-THROTTLE: 8 KB note synced under the gsm speed profile; restored to full in finally.
await step("G-THROTTLE 8 KB note under gsm speed", async () => {
  await createNote(TH, "TH");
  const t0 = Date.now();
  host(["emu", "network", "speed", "gsm"]);
  let outcome;
  let tapped;
  try {
    tapped = await tapSync("throttle");
    const first = await pollNote(TH.body.slice(0, 40), tapped, 360000);
    outcome = await waitOutcome(120000);
    note(`G-THROTTLE first-visible=${String(first)}ms outcome=${JSON.stringify(outcome)}`);
  } finally {
    host(["emu", "network", "speed", "full"]);
    note("G-THROTTLE speed restored to full");
  }
  const items = await listing();
  const hits = notesWith(items, TH.title);
  const bodyComplete = hits[0] ? hits[0].text.includes(TH.body) : false;
  note(`G-THROTTLE type1 files=${hits.length} server-body-complete=${bodyComplete} body-sha256=${sha256(TH.body)} elapsed=${Date.now() - t0}ms`);
  save("throttle-logcat.txt", scrub(logcatNow()));
});

// G-BATCH: offline batch of create, create, edit, delete; reconnect; sync; check the type_ 1 set.
await step("G-BATCH offline create, create, edit, delete", async () => {
  airplane(true); await sleep(2000);
  await createNote(B1, "B1");
  await createNote(B2, "B2");
  await editTitle(B1.title, B1_EDIT, "B1-edit");
  // Delete B2 through the UI: open its context menu and look for a delete entry (dumped; recorded as a gap if absent).
  await ensureMain("B2-delete");
  await (await driver.$(`android=new UiSelector().descriptionContains("${B2.title}")`)).click();
  await sleep(2000);
  await ev.capture("B2-open-for-delete", await driver.getPageSource());
  const menu = await driver.$('android=new UiSelector().description("More options")');
  if (await menu.isExisting()) {
    await menu.click();
    await sleep(1500);
    await ev.capture("B2-more-options", await driver.getPageSource());
    const del = await driver.$('android=new UiSelector().textContains("Delete")');
    if (await del.isExisting()) { await del.click(); await sleep(1500); note("G-BATCH delete menu entry tapped"); }
    else note("G-BATCH no Delete entry in More options (gap)");
    const confirm = await driver.$('android=new UiSelector().textContains("OK")');
    if (await confirm.isExisting()) { await confirm.click(); await sleep(1500); }
  } else {
    note("G-BATCH no More options control on the note (gap)");
  }
  await ensureMain("B2-after-delete");
  airplane(false); await sleep(4000);
  const t = await tapSync("batch");
  const seenB1 = await pollNote(B1_EDIT, t, 240000);
  const outcome = await waitOutcome(120000);
  await sleep(3000);
  const items = await listing();
  const b1 = notesWith(items, B1.title).length;
  const b1edit = notesWith(items, B1_EDIT).length;
  const b2 = notesWith(items, B2.title).length;
  note(`G-BATCH seen-b1-edit=${String(seenB1)}ms outcome=${JSON.stringify(outcome)} b1-notes=${b1} b1-edit-notes=${b1edit} b2-notes=${b2}`);
  save("batch-listing.json", JSON.stringify(items.map(({ text, ...r }) => r), null, 2));
});

// G-DOZE: note N offline; reconnect; deep idle for 60 s; unforce; relaunch the app; poll the server for N.
await step("G-DOZE queued note N, deep idle, relaunch", async () => {
  airplane(true); await sleep(2000);
  await createNote(N, "N");
  airplane(false); await sleep(4000);
  const before = sh("dumpsys deviceidle get deep").out.trim();
  sh("dumpsys deviceidle enable deep");
  const forced = sh("cmd deviceidle force-idle").out.trim();
  await sleep(60000);
  const idleState = sh("dumpsys deviceidle get deep").out.trim();
  sh("cmd deviceidle unforce");
  note(`G-DOZE deep before=${before} force-idle=${forced} state-during=${idleState}`);
  host(["shell", "am", "force-stop", "net.cozic.joplin"]);
  await sleep(3000);
  host(["shell", "am", "start", "-n", "net.cozic.joplin/net.cozic.joplin.MainActivity"]);
  const t = Date.now();
  const landed = await pollNote(N.body, t, 240000);
  note(`G-DOZE N landed on server after relaunch: ${String(landed)}ms`);
  save("doze-listing-check.txt", `landed_ms=${String(landed)}\n`);
});

await step("close session", async () => { if (driver) await driver.deleteSession().catch(() => undefined); });
airplane(false);
sh("cmd deviceidle unforce");
note(`round10 done stepOk=${JSON.stringify(stepOk)}`);
save("s9-logcat-final.txt", scrub(logcatNow()));
