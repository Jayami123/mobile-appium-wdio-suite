// PROBE ONLY (never merged). Round 9 for Lane 4: four gates in one run.
//  G4       two-writer conflict on note J: J synced; device edits J's body offline; the server item is changed by a PUT
//           (body and updated_time bumped); both sync. Dumps and the listing decide the outcome. Counts use type_ 1 only.
//  G-DEL    SYNC-006: note Q synced; device edits Q offline; the server deletes Q's item (DELETE); both sync. Observed:
//           whether the local edit survives on screen and whether the server item comes back.
//  G-CUT-1.1  cut 1.1 s after the tap (round 4 timing) on an offline note H, as its own observation.
//  G-CUT-0.3  cut 0.3 s after the tap (round 5 timing) on an offline note I, as its own observation.
// Round 8 finding recorded: the replay's second server file was a revision (type_ 13), not a note; counts filter type_ 1.
import { mkdirSync, writeFileSync, appendFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { remote } from "webdriverio";
import { readHarnessSecrets } from "../dist/src/fixtures/harness-secrets.js";
import { Evidence } from "../dist/src/fixtures/evidence.js";
import { selectWebDav, fillWebDavSettings, saveAndVerify, JOPLIN_WEBDAV_URL_FROM_EMULATOR } from "../dist/src/page-objects/joplin/webdav-settings.page.js";
import { basicAuthorization, ownerFilesBase, davUrl, propfindDepth1, get, put, remove, OWNER_USER } from "../dist/src/oracles/webdav.js";
import { APPIUM, JOPLIN_APP, sessionCapabilities } from "../dist/wdio.conf.js";

const ROOT = process.cwd();
const ART = join(ROOT, "artifacts", "lane4-probe", "round9");
mkdirSync(ART, { recursive: true });
const ev = new Evidence(join(ART, "ui"));
const note = (line) => appendFileSync(join(ART, "notes.txt"), `${new Date().toISOString()} ${line}\n`);
const save = (name, text) => writeFileSync(join(ART, name), text, "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const suffix = randomBytes(4).toString("hex");
const mk = (tag) => ({ title: `l4-probe-${tag}-${suffix}`, body: `l4 probe body ${tag} ${suffix}` });
const J = mk("j");
const Q = mk("q");
const H = mk("h");
const I = mk("i");
const DEV = `dev-${suffix}`;
const SRV = `srv-${suffix}`;
const QDEV = `qdev-${suffix}`;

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
const sleepMs = sleep;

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
// Note-level counts: only type_ 1 items (revisions are type_ 13 and carry the marker inside their diffs).
const notesWith = (items, marker) => items.filter((i) => i.type === "1" && i.text.includes(marker));
async function pollNote(marker, startMs, timeoutMs) {
  while (Date.now() - startMs < timeoutMs) {
    if (notesWith(await listing(), marker).length > 0) return Date.now() - startMs;
    await sleepMs(500);
  }
  return null;
}
async function waitOutcome(timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const log = logcatNow();
    if (/Sync: finished/.test(log)) return { outcome: /Network request failed/.test(log) ? "finished-after-network-error" : "finished", ms: Date.now() - start, scheduledStarts: (log.match(/Starting scheduled sync/g) ?? []).length };
    await sleepMs(1000);
  }
  return { outcome: "timeout", ms: timeoutMs };
}

let driver;
async function waitForMain(label, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const src = await driver.getPageSource();
    if (src.includes('content-desc="Add new"')) { note(`waitForMain ${label}: after ${String(Date.now() - start)} ms`); return src; }
    await sleepMs(3000);
  }
  throw new Error(`waitForMain ${label}`);
}
async function ensureMain(label) {
  for (let i = 0; i < 6; i++) {
    const src = await driver.getPageSource();
    if (src.includes('content-desc="Add new"')) return src;
    await ev.capture(`nav-${label}-${i}`, src);
    await driver.back();
    await sleepMs(1500);
  }
  throw new Error(`ensureMain ${label}`);
}
async function dismissGeo(label) {
  const src = await driver.getPageSource();
  if (!src.includes("Save geolocation?")) return;
  await ev.capture(`${label}-geo`, src);
  await (await driver.$('android=new UiSelector().description("No")')).click();
  await sleepMs(1000);
}
async function createNote(n, label) {
  await ensureMain(label);
  await (await driver.$('android=new UiSelector().description("Add new")')).click();
  await sleepMs(1500);
  await (await driver.$('android=new UiSelector().description("New note")')).click();
  await sleepMs(2000);
  await dismissGeo(label);
  let edits = [];
  for (let t = 0; t < 20; t++) {
    edits = await driver.$$('android=new UiSelector().className("android.widget.EditText")');
    if (edits.length >= 2) break;
    await sleepMs(1000);
  }
  if (edits.length < 2) throw new Error(`createNote ${label}: no fields`);
  await edits[0].setValue(n.title);
  try { if (await driver.isKeyboardShown()) await driver.hideKeyboard(); } catch {}
  await edits[1].setValue(n.body);
  try { if (await driver.isKeyboardShown()) await driver.hideKeyboard(); } catch {}
  await driver.back();
  await sleepMs(2500);
  await ensureMain(`${label}-saved`);
}
async function editBody(title, newBody, label) {
  await ensureMain(label);
  await (await driver.$(`android=new UiSelector().descriptionContains("${title}")`)).click();
  await sleepMs(2500);
  await ev.capture(`${label}-editor`, await driver.getPageSource());
  const edits = await driver.$$('android=new UiSelector().className("android.widget.EditText")');
  note(`editBody ${label}: EditText=${edits.length}`);
  if (edits.length >= 2) {
    await edits[1].setValue(newBody);
    try { if (await driver.isKeyboardShown()) await driver.hideKeyboard(); } catch {}
  }
  await driver.back();
  await sleepMs(2500);
  await ensureMain(`${label}-back`);
}
async function openDrawer(label) {
  await ensureMain(label);
  await (await driver.$('android=new UiSelector().description("Sidebar")')).click();
  await sleepMs(2000);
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

// G4: J synced; device edit offline; server PUT; sync; both markers searched in type_ 1 items.
await step("G4 J synced, device edit offline, server PUT, sync", async () => {
  await createNote(J, "J");
  const t = await tapSync("J");
  await pollNote(J.body, t, 180000);
  await waitOutcome(90000);
  airplane(true); await sleepMs(2000);
  await editBody(J.title, `${J.body} ${DEV}`, "J-device");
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
  save("g4-server-before.txt", jFile.text);
  save("g4-server-after.txt", newText);
  airplane(false); await sleepMs(4000);
  const t2 = await tapSync("J-conflict");
  const outcome = await waitOutcome(120000);
  await sleepMs(3000);
  await ev.capture("J-after-conflict-sync", await driver.getPageSource());
  const after = await listing();
  const dev = notesWith(after, DEV).map((i) => ({ file: i.file, title: i.title, updated: i.updated }));
  const srv = notesWith(after, SRV).map((i) => ({ file: i.file, title: i.title, updated: i.updated }));
  note(`G4 outcome=${JSON.stringify(outcome)} tapped=${String(t2)} dev-notes=${JSON.stringify(dev)} srv-notes=${JSON.stringify(srv)}`);
  save("g4-listing-after.json", JSON.stringify(after.map(({ text, ...r }) => r), null, 2));
  for (const i of after.filter((x) => x.text.includes(J.body))) save(`g4-hit-${i.file}`, i.text);
});

// G-DEL: Q synced; device edit offline; server DELETE of Q's note item; sync; observe what survives.
await step("G-DEL Q synced, offline device edit, server delete, sync", async () => {
  await createNote(Q, "Q");
  const t = await tapSync("Q");
  await pollNote(Q.body, t, 180000);
  await waitOutcome(90000);
  airplane(true); await sleepMs(2000);
  await editBody(Q.title, `${Q.body} ${QDEV}`, "Q-device");
  const items = await listing();
  const qFile = items.find((i) => i.type === "1" && i.title === Q.title);
  if (qFile === undefined) throw new Error("G-DEL: Q note file not found on the server");
  const del = await remove(davUrl(ROOT_URL, qFile.file), auth);
  note(`G-DEL server DELETE ${qFile.file} status=${String(del.status)}`);
  airplane(false); await sleepMs(4000);
  const t2 = await tapSync("Q-after-delete");
  const outcome = await waitOutcome(120000);
  await sleepMs(3000);
  const onScreen = (await driver.getPageSource()).includes(Q.title);
  const after = await listing();
  const back = notesWith(after, Q.body).length;
  const localEditOnScreen = (await driver.getPageSource()).includes(QDEV);
  note(`G-DEL outcome=${JSON.stringify(outcome)} tapped=${String(t2)} title-on-screen=${onScreen} local-edit-on-screen=${localEditOnScreen} server-type1-with-Q=${back}`);
  await ev.capture("Q-after-delete-sync", await driver.getPageSource());
  save("gdel-listing-after.json", JSON.stringify(after.map(({ text, ...r }) => r), null, 2));
});

// G-CUT 1.1 s: offline H, reconnect, sync, cut 1.1 s after the tap, restore after the outcome.
await step("G-CUT 1.1 s note H", async () => {
  airplane(true); await sleepMs(2000);
  await createNote(H, "H");
  airplane(false); await sleepMs(4000);
  const t = await tapSync("H");
  await sleepMs(1100);
  airplane(true);
  note("G-CUT-1.1 cut at 1.1 s");
  let outcome;
  try { outcome = await waitOutcome(60000); }
  finally { airplane(false); note("G-CUT-1.1 restored"); }
  const visible = await pollNote(H.body, Date.now(), 120000);
  note(`G-CUT-1.1 outcome=${JSON.stringify(outcome)} note-visible-after-restore=${String(visible)}ms notes=${notesWith(await listing(), H.body).length}`);
  save("gcut-1.1-logcat.txt", scrub(logcatNow()));
});

// G-CUT 0.3 s: offline I, same protocol, cut 0.3 s after the tap.
await step("G-CUT 0.3 s note I", async () => {
  airplane(true); await sleepMs(2000);
  await createNote(I, "I");
  airplane(false); await sleepMs(4000);
  const t = await tapSync("I");
  await sleepMs(300);
  airplane(true);
  note("G-CUT-0.3 cut at 0.3 s");
  let outcome;
  try { outcome = await waitOutcome(60000); }
  finally { airplane(false); note("G-CUT-0.3 restored"); }
  const visible = await pollNote(I.body, Date.now(), 120000);
  note(`G-CUT-0.3 outcome=${JSON.stringify(outcome)} note-visible-after-restore=${String(visible)}ms notes=${notesWith(await listing(), I.body).length}`);
  save("gcut-0.3-logcat.txt", scrub(logcatNow()));
});

await step("close session", async () => { if (driver) await driver.deleteSession(); });
airplane(false);
note(`round9 done stepOk=${JSON.stringify(stepOk)}`);
save("s9-logcat-final.txt", scrub(logcatNow()));
