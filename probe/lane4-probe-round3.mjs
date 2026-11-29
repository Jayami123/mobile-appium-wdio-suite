// PROBE ONLY (never merged). Round 3 for Lane 4.
// Round 2 facts used: "Add new" (fab) opens a speed-dial menu; "New note" (content-desc) is the editor entry; "Attachment"
// is the file-attachment entry. The Appium session died after a 240 s idle wait (newCommandTimeout 180 s), so this round
// raises newCommandTimeout to 600 s (a session cap, not a job cap). The logcat is saved even when a step fails.
// Checks: the editor's input fields (EditText or any editable node), a note through the UI, a baseline sync with a
// server oracle, an airplane cut mid-sync (restore in finally), the SQLite read, and a dump of the attachment entry.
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
const ART = join(ROOT, "artifacts", "lane4-probe", "round3");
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
const scrubbedLogcat = () =>
  host(["logcat", "-d"]).out.split("\n").filter((l) => !/password|token|secret|authorization/i.test(l)).join("\n");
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
    await driver.back();
    await sleep(1500);
  }
  throw new Error(`ensureMain ${label}: main list not reached in 6 back presses`);
}

async function openDrawer(label) {
  await ensureMain(label);
  await (await driver.$('android=new UiSelector().description("Sidebar")')).click();
  await sleep(2000);
  const src = await ev.capture(`${label}-drawer`, await driver.getPageSource());
  const m = src.match(/content-desc="1\. Welcome to Joplin!"[^>]*bounds="\[(\d+),/);
  const x = m ? Number(m[1]) : null;
  note(`openDrawer ${label}: first note left x=${String(x)}`);
  if (x === null || x < 100) throw new Error(`openDrawer ${label}: drawer not confirmed (first note x=${String(x)})`);
}

// Find editable fields: EditText first; if none, every node the dump marks editable or focusable as a text input.
async function editableFields() {
  const edits = await driver.$$('android=new UiSelector().className("android.widget.EditText")');
  if (edits.length > 0) return { kind: "EditText", els: edits };
  const src = await driver.getPageSource();
  const cands = [...src.matchAll(/<[^>]*class="([^"]+)"[^>]*>/g)]
    .map((m) => m[0])
    .filter((n) => /editable="true"|text-entry-key="true"|class="[^"]*(Edit|Input)[^"]*"/i.test(n));
  note(`editableFields: no EditText; editable-like nodes=${cands.length}`);
  for (const c of cands.slice(0, 6)) note(`  candidate: ${c.slice(0, 220)}`);
  return { kind: "none", els: [] };
}

async function createNote(title, body, label) {
  await ensureMain(label);
  await (await driver.$('android=new UiSelector().description("Add new")')).click();
  await sleep(1500);
  await ev.capture(`${label}-speed-dial`, await driver.getPageSource());
  await (await driver.$('android=new UiSelector().description("New note")')).click();
  await sleep(3000);
  await ev.capture(`${label}-editor`, await driver.getPageSource());
  const fields = await editableFields();
  note(`createNote ${label}: field kind=${fields.kind} count=${fields.els.length}`);
  if (fields.els.length >= 1) {
    await fields.els[0].setValue(title);
    try { if (await driver.isKeyboardShown()) await driver.hideKeyboard(); } catch {}
  }
  if (fields.els.length >= 2) {
    await fields.els[1].setValue(body);
    try { if (await driver.isKeyboardShown()) await driver.hideKeyboard(); } catch {}
  }
  await ev.capture(`${label}-typed`, await driver.getPageSource());
  await driver.back();
  await sleep(2500);
  const list = await ensureMain(`${label}-after-save`);
  note(`createNote ${label}: title on list=${list.includes(title)}`);
  if (!list.includes(title)) throw new Error(`createNote ${label}: title not on the list after save`);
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
    if (markers.every((mk) => seen[mk] !== undefined)) return { ok: true, seen };
    await sleep(pollMs);
  }
  return { ok: false, seen };
}

await step("S0 session", async () => {
  driver = await remote({
    hostname: APPIUM.hostname, port: APPIUM.port, path: APPIUM.path, logLevel: "warn",
    capabilities: { ...sessionCapabilities(JOPLIN_APP), "appium:newCommandTimeout": 600 },
  });
});

await step("S1 configure WebDAV", async () => {
  await selectWebDav(driver, ev);
  await fillWebDavSettings(driver, ev, JOPLIN_WEBDAV_URL_FROM_EMULATOR, OWNER_USER, secrets.ownerPassword);
  await saveAndVerify(driver, ev, JOPLIN_WEBDAV_URL_FROM_EMULATOR, OWNER_USER);
});

await step("S2 note A through the UI", () => createNote(TITLE1, BODY1, "noteA"));

await step("S3 baseline sync with server oracle", async () => {
  await openDrawer("baseline");
  host(["logcat", "-c"]);
  try {
    await (await driver.$('android=new UiSelector().description("Synchronize")')).click();
    const r = await awaitServer([TITLE1, BODY1], 240000, 5000);
    note(`S3 server oracle ok=${r.ok} seen=${JSON.stringify(r.seen)}`);
  } finally {
    save("s3-logcat.txt", scrubbedLogcat());
  }
});

await step("S4 note B, then sync with airplane cut mid-sync", async () => {
  await createNote(TITLE2, BODY2, "noteB");
  await openDrawer("cut");
  host(["logcat", "-c"]);
  await (await driver.$('android=new UiSelector().description("Synchronize")')).click();
  await sleep(1500);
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
  note(`S4 server oracle ok=${r.ok} seen=${JSON.stringify(r.seen)}`);
  save("s4-logcat.txt", scrubbedLogcat());
  await ev.capture("cut-after-recovery", await driver.getPageSource());
});

await step("S5 attachment entry (record only)", async () => {
  await ensureMain("attach");
  await (await driver.$('android=new UiSelector().description("Add new")')).click();
  await sleep(1500);
  await (await driver.$('android=new UiSelector().description("Attachment")')).click();
  await sleep(3000);
  await ev.capture("attach-after-tap", await driver.getPageSource());
  await driver.back();
  await sleep(1500);
});

await step("S6 close session", async () => {
  if (driver) await driver.deleteSession();
});

await step("S7 SQLite read on the runner (raw file stays outside artifacts)", async () => {
  host(["root"]);
  await sleep(2000);
  const tmp = join(tmpdir(), `l4-probe-${suffix}`);
  mkdirSync(tmp, { recursive: true });
  const dbPath = join(tmp, "joplin.sqlite");
  try {
    writeFileSync(dbPath, execFileSync("adb", ["exec-out", "cat", "/data/data/net.cozic.joplin/databases/joplin.sqlite"], { maxBuffer: 256 * 1024 * 1024 }));
    const db = new DatabaseSync(dbPath, { readOnly: true });
    const counts = {};
    for (const t of ["notes", "folders", "resources", "note_tags", "tags", "sync_items", "deleted_items"]) {
      counts[t] = db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c;
    }
    const probeNotes = db.prepare("SELECT id, title, parent_id, is_conflict, updated_time FROM notes WHERE title LIKE 'l4-probe-%'").all();
    db.close();
    save("s7-sqlite-report.json", JSON.stringify({ counts, probeNotes }, null, 2));
    note(`S7 sqlite counts=${JSON.stringify(counts)} probeNotes=${probeNotes.length}`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

save("s8-logcat-final.txt", scrubbedLogcat());
note("round3 done");
