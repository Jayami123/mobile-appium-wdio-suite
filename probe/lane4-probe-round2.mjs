// PROBE ONLY (never merged). Round 2 for Lane 4.
// Fixes round 1 navigation: it returns to the main list by checking for the "Add new" control, not by one back press.
// Covers: note through the UI (title and body), drawer open verified by the first note's x position, baseline sync with a
// server completion oracle (poll for the marker in the server item bodies), a mid-sync airplane-mode cut with restore in
// finally, and a read of Joplin's SQLite on the runner. The raw DB is never written under artifacts/ (settings may hold
// the sync password), so only table names and the probe's own rows are saved.
import { mkdirSync, writeFileSync, appendFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { remote } from "webdriverio";
import { DatabaseSync } from "node:sqlite";
import { readHarnessSecrets } from "../dist/src/fixtures/harness-secrets.js";
import { Evidence } from "../dist/src/fixtures/evidence.js";
import { selectWebDav, fillWebDavSettings, saveAndVerify, JOPLIN_WEBDAV_URL_FROM_EMULATOR } from "../dist/src/page-objects/joplin/webdav-settings.page.js";
import { basicAuthorization, ownerFilesBase, davUrl, propfindDepth1, get, OWNER_USER } from "../dist/src/oracles/webdav.js";
import { APPIUM, JOPLIN_APP, sessionCapabilities } from "../dist/wdio.conf.js";

const ROOT = process.cwd();
const ART = join(ROOT, "artifacts", "lane4-probe", "round2");
mkdirSync(ART, { recursive: true });
const ev = new Evidence(join(ART, "ui"));
const note = (line) => appendFileSync(join(ART, "notes.txt"), `${new Date().toISOString()} ${line}\n`);
const save = (name, text) => writeFileSync(join(ART, name), text, "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const suffix = randomBytes(4).toString("hex");
const TITLE1 = `l4-probe-a-${suffix}`;
const BODY1 = `l4 probe body a ${suffix}`;
const TITLE2 = `l4-probe-b-${suffix}`;
const BODY2 = `l4 probe body b ${suffix}`;

function sh(cmd, timeout = 30000) {
  try { return { ok: true, out: execFileSync("adb", ["shell", cmd], { encoding: "utf8", timeout }) }; }
  catch (e) { return { ok: false, out: String(e.stdout ?? "") + String(e.stderr ?? "") }; }
}
function host(args, timeout = 60000) {
  try { return { ok: true, out: execFileSync("adb", args, { encoding: "utf8", timeout, maxBuffer: 256 * 1024 * 1024 }) }; }
  catch (e) { return { ok: false, out: String(e.stdout ?? "") + String(e.stderr ?? "") }; }
}
async function step(label, fn) {
  note(`STEP ${label} begin`);
  try { const r = await fn(); note(`STEP ${label} ok`); return r; }
  catch (e) { note(`STEP ${label} FAILED: ${e?.message ?? e}`); return undefined; }
}

const secrets = readHarnessSecrets(ROOT);
const auth = basicAuthorization(OWNER_USER, secrets.ownerPassword);
const JOPLIN_ROOT = davUrl(ownerFilesBase("http://127.0.0.1:8080"), "Joplin");

let driver;

async function ensureMain(label) {
  for (let i = 0; i < 6; i++) {
    const src = await driver.getPageSource();
    if (src.includes('content-desc="Add new"')) { note(`ensureMain ${label}: main after ${i} back presses`); return src; }
    await ev.capture(`nav-${label}-${i}`, src);
    note(`ensureMain ${label}: not on main, back press ${i + 1}`);
    await driver.back();
    await sleep(1500);
  }
  throw new Error(`ensureMain ${label}: main list not reached in 6 back presses`);
}

async function openDrawer(label) {
  await ensureMain(label);
  await ev.capture(`${label}-before-sidebar`, await driver.getPageSource());
  await (await driver.$('android=new UiSelector().description("Sidebar")')).click();
  await sleep(2000);
  const src = await ev.capture(`${label}-drawer`, await driver.getPageSource());
  const m = src.match(/content-desc="1\. Welcome to Joplin!"[^>]*bounds="\[(\d+),/);
  const x = m ? Number(m[1]) : null;
  note(`openDrawer ${label}: first note left x=${String(x)} (closed=0, open≈266)`);
  if (x === null || x < 100) throw new Error(`openDrawer ${label}: drawer not confirmed (first note x=${String(x)})`);
}

async function createNote(title, body, label) {
  await ensureMain(label);
  await (await driver.$('android=new UiSelector().description("Add new")')).click();
  await sleep(3000);
  await ev.capture(`${label}-editor`, await driver.getPageSource());
  const edits = await driver.$$('android=new UiSelector().className("android.widget.EditText")');
  note(`createNote ${label}: EditText count=${edits.length}`);
  if (edits.length < 1) throw new Error(`createNote ${label}: no EditText in the editor`);
  await edits[0].setValue(title);
  try { if (await driver.isKeyboardShown()) await driver.hideKeyboard(); } catch {}
  if (edits.length >= 2) {
    await edits[1].setValue(body);
    try { if (await driver.isKeyboardShown()) await driver.hideKeyboard(); } catch {}
  }
  await ev.capture(`${label}-typed`, await driver.getPageSource());
  const attach = [...(await driver.getPageSource()).matchAll(/content-desc="([^"]*[Aa]ttach[^"]*)"/g)].map((m) => m[1]);
  note(`createNote ${label}: attach-like descriptions=${JSON.stringify(attach)}`);
  await driver.back();
  await sleep(2500);
  const list = await ensureMain(`${label}-after-save`);
  note(`createNote ${label}: title on list=${list.includes(title)}`);
  await ev.capture(`${label}-list-after`, list);
}

// Polls the server until every marker appears in some .md item body, or the deadline passes. No fixed sleep.
async function awaitServer(markers, timeoutMs, pollMs) {
  const deadline = Date.now() + timeoutMs;
  const seen = {};
  while (Date.now() < deadline) {
    const listing = await propfindDepth1(JOPLIN_ROOT, auth);
    const body = Buffer.from(listing.body).toString("utf8");
    const names = [...body.matchAll(/<d:href>([^<]+\.md)<\/d:href>/g)].map((m) => decodeURIComponent(m[1]).split("/").pop());
    for (const name of names) {
      const r = await get(davUrl(JOPLIN_ROOT, name), auth);
      const text = Buffer.from(r.body).toString("utf8");
      for (const mk of markers) if (text.includes(mk)) seen[mk] = name;
    }
    if (markers.every((mk) => seen[mk] !== undefined)) return { ok: true, seen, elapsedMs: Date.now() - (deadline - timeoutMs) };
    await sleep(pollMs);
  }
  return { ok: false, seen, elapsedMs: timeoutMs };
}

await step("S0 session", async () => {
  driver = await remote({ hostname: APPIUM.hostname, port: APPIUM.port, path: APPIUM.path, logLevel: "warn", capabilities: sessionCapabilities(JOPLIN_APP) });
});

await step("S1 configure WebDAV", async () => {
  await selectWebDav(driver, ev);
  await fillWebDavSettings(driver, ev, JOPLIN_WEBDAV_URL_FROM_EMULATOR, OWNER_USER, secrets.ownerPassword);
  await saveAndVerify(driver, ev, JOPLIN_WEBDAV_URL_FROM_EMULATOR, OWNER_USER);
});

await step("S2 note A through the UI", () => createNote(TITLE1, BODY1, "noteA"));

await step("S3 baseline sync with server oracle", async () => {
  await openDrawer("baseline");
  sh("logcat -c");
  await (await driver.$('android=new UiSelector().description("Synchronize")')).click();
  const r = await awaitServer([TITLE1, BODY1], 240000, 5000);
  note(`S3 server oracle ok=${r.ok} seen=${JSON.stringify(r.seen)} elapsedMs=${r.elapsedMs}`);
  save("s3-logcat.txt", host(["logcat", "-d"]).out.split("\n").filter((l) => !/password|token|secret|authorization/i.test(l)).join("\n"));
  await ev.capture("baseline-after-sync", await driver.getPageSource());
});

await step("S4 note B, then sync with airplane cut mid-sync", async () => {
  await createNote(TITLE2, BODY2, "noteB");
  await openDrawer("cut");
  sh("logcat -c");
  await (await driver.$('android=new UiSelector().description("Synchronize")')).click();
  await sleep(1500);
  note("S4 cut: enabling airplane mode");
  try {
    const c = sh("cmd connectivity airplane-mode enable");
    note(`S4 cut cmd ok=${c.ok}: ${c.out.trim()}`);
    await sleep(20000);
    await ev.capture("cut-during-sync", await driver.getPageSource());
  } finally {
    const r = sh("cmd connectivity airplane-mode disable");
    note(`S4 restore cmd ok=${r.ok}: ${r.out.trim()}`);
    await sleep(5000);
  }
  const r = await awaitServer([TITLE2, BODY2], 300000, 5000);
  note(`S4 server oracle ok=${r.ok} seen=${JSON.stringify(r.seen)} elapsedMs=${r.elapsedMs}`);
  save("s4-logcat.txt", host(["logcat", "-d"]).out.split("\n").filter((l) => !/password|token|secret|authorization/i.test(l)).join("\n"));
  await ev.capture("cut-after-recovery", await driver.getPageSource());
});

await step("S5 close session", async () => {
  if (driver) await driver.deleteSession();
});

await step("S6 SQLite read on the runner (raw file stays outside artifacts)", async () => {
  host(["root"]);
  await sleep(2000);
  const tmp = join(tmpdir(), `l4-probe-${suffix}`);
  mkdirSync(tmp, { recursive: true });
  const dbPath = join(tmp, "joplin.sqlite");
  try {
    const bytes = execFileSync("adb", ["exec-out", "cat", "/data/data/net.cozic.joplin/databases/joplin.sqlite"], { maxBuffer: 256 * 1024 * 1024 });
    writeFileSync(dbPath, bytes);
    const db = new DatabaseSync(dbPath, { readOnly: true });
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map((r) => r.name);
    const report = { tables, counts: {}, probeNotes: [], probeNoteColumns: [] };
    for (const t of ["notes", "folders", "resources", "note_tags", "tags", "sync_items", "deleted_items"]) {
      if (tables.includes(t)) report.counts[t] = db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c;
    }
    if (tables.includes("notes")) {
      report.probeNoteColumns = db.prepare("PRAGMA table_info(notes)").all().map((r) => r.name);
      const want = ["id", "title", "parent_id", "is_conflict", "updated_time"].filter((c) => report.probeNoteColumns.includes(c));
      report.probeNotes = db.prepare(`SELECT ${want.join(", ")} FROM notes WHERE title LIKE 'l4-probe-%'`).all();
    }
    db.close();
    save("s6-sqlite-report.json", JSON.stringify(report, null, 2));
    note(`S6 sqlite tables=${tables.length} counts=${JSON.stringify(report.counts)} probeNotes=${report.probeNotes.length}`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

await step("S7 logcat final", async () => {
  save("s7-logcat-final.txt", host(["logcat", "-d"]).out.split("\n").filter((l) => !/password|token|secret|authorization/i.test(l)).join("\n"));
});
note("round2 done");
