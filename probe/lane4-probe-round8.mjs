// PROBE ONLY (never merged). Round 8 for Lane 4: two gates in one run.
//  G-ATTACH  SYNC-001 binary: a 64 KiB random file is pushed to /sdcard/Download; the note speed-dial "Attachment" entry
//            opens the system picker; the file is chosen through the picker (dumped at every step); a note with the
//            attachment is created and synced; the server must hold a type_4 item and a .resource/<id> blob whose SHA-256
//            equals the file's. Lane 4 round 7 showed the cold-start wait is needed before any back press (test bug fixed).
//  G-DUP     round 6's D-files=2: note P is created online and synced; the file count for P's marker is recorded; a
//            replay sync with no local changes follows; the count is recorded again. A rise is a duplicate upload.
// WebDAV is configured with the Lane 0 helper (selectWebDav opens the drawer itself). Probe-only parsing.
import { mkdirSync, writeFileSync, appendFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { remote } from "webdriverio";
import { readHarnessSecrets } from "../dist/src/fixtures/harness-secrets.js";
import { Evidence } from "../dist/src/fixtures/evidence.js";
import { selectWebDav, fillWebDavSettings, saveAndVerify, JOPLIN_WEBDAV_URL_FROM_EMULATOR } from "../dist/src/page-objects/joplin/webdav-settings.page.js";
import { basicAuthorization, ownerFilesBase, davUrl, propfindDepth1, get, OWNER_USER } from "../dist/src/oracles/webdav.js";
import { APPIUM, JOPLIN_APP, sessionCapabilities } from "../dist/wdio.conf.js";

const ROOT = process.cwd();
const ART = join(ROOT, "artifacts", "lane4-probe", "round8");
mkdirSync(ART, { recursive: true });
const ev = new Evidence(join(ART, "ui"));
const note = (line) => appendFileSync(join(ART, "notes.txt"), `${new Date().toISOString()} ${line}\n`);
const save = (name, text) => writeFileSync(join(ART, name), text, "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const suffix = randomBytes(4).toString("hex");
const P = { title: `l4-probe-p-${suffix}`, body: `l4 probe body p ${suffix}` };
const A = { title: `l4-probe-a-${suffix}`, body: `l4 probe body a ${suffix}` };
const FILE_NAME = `l4-probe-${suffix}.bin`;
const FILE_PATH = join(tmpdir(), FILE_NAME);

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
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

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
async function waitForMain(label, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const src = await driver.getPageSource();
    if (src.includes('content-desc="Add new"')) { note(`waitForMain ${label}: after ${String(Date.now() - start)} ms`); return src; }
    await sleep(3000);
  }
  throw new Error(`waitForMain ${label}: note list not shown within ${String(timeoutMs)} ms`);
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
async function openEditorFromSpeedDial(label, entry) {
  await ensureMain(label);
  await (await driver.$('android=new UiSelector().description("Add new")')).click();
  await sleep(1500);
  await ev.capture(`${label}-speed-dial`, await driver.getPageSource());
  await (await driver.$(`android=new UiSelector().description("${entry}")`)).click();
  await sleep(2000);
}
async function createNote(n, label) {
  await openEditorFromSpeedDial(label, "New note");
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

// G-DUP: note P online, sync, count; replay sync with no change, count again.
await step("G-DUP P online, sync, replay sync", async () => {
  await createNote(P, "P");
  const t = await tapSync("P");
  const first = await pollMarker(P.body, t, 180000);
  const o1 = await waitOutcome(90000);
  const c1 = withMarker(await listing(), P.body).length;
  note(`G-DUP first-visible=${String(first)}ms outcome=${JSON.stringify(o1)} files-after-first=${c1}`);
  const t2 = await tapSync("P-replay");
  const o2 = await waitOutcome(90000);
  await sleep(5000);
  const items = await listing();
  const c2 = withMarker(items, P.body).length;
  note(`G-DUP replay outcome=${JSON.stringify(o2)} tapped=${String(t2)} files-after-replay=${c2} total-md=${items.length}`);
  save("gdup-listing.json", JSON.stringify(items.map(({ text, ...r }) => r), null, 2));
  for (const h of withMarker(items, P.body)) save(`gdup-hit-${h.file}`, h.text);
  save("gdup-s-logcat.txt", scrub(logcatNow()));
});

// G-ATTACH: push a 64 KiB random file, pick it through the system picker, sync, verify the resource blob hash.
await step("G-ATTACH picker, sync, blob SHA-256", async () => {
  const bytes = randomBytes(64 * 1024);
  writeFileSync(FILE_PATH, bytes);
  const expected = sha256(bytes);
  note(`G-ATTACH file ${String(bytes.length)} bytes sha256=${expected}`);
  const push = host(["push", FILE_PATH, `/sdcard/Download/${FILE_NAME}`]);
  note(`G-ATTACH adb push ok=${push.ok}: ${push.out.trim()}`);
  await ensureMain("attach");
  await (await driver.$('android=new UiSelector().description("Add new")')).click();
  await sleep(1500);
  await (await driver.$('android=new UiSelector().description("Attachment")')).click();
  await sleep(3000);
  await ev.capture("attach-picker-0", await driver.getPageSource());
  for (const [i, label] of [["Show roots", "roots"], ["Downloads", "downloads"], [FILE_NAME, "file"]]) {
    const src = await driver.getPageSource();
    const hit = src.includes(`"${i}"`) || src.includes(`>${i}<`);
    note(`G-ATTACH picker step ${label}: '${i}' present=${hit}`);
    if (hit) {
      const el = await driver.$(`android=new UiSelector().descriptionContains("${i}")`);
      if (await el.isExisting()) await el.click();
      else await (await driver.$(`android=new UiSelector().textContains("${i}")`)).click();
      await sleep(2500);
    }
    await ev.capture(`attach-picker-${label}`, await driver.getPageSource());
  }
  // The picker tap above should land on the file and return to the editor; record the state either way.
  const editorSrc = await driver.getPageSource();
  note(`G-ATTACH editor after pick: EditText=${(editorSrc.match(/android\.widget\.EditText/g) ?? []).length}`);
  await ev.capture("attach-after-pick", editorSrc);
  const edits = await driver.$$('android=new UiSelector().className("android.widget.EditText")');
  if (edits.length >= 2) {
    await edits[0].setValue(A.title);
    try { if (await driver.isKeyboardShown()) await driver.hideKeyboard(); } catch {}
    await edits[1].setValue(A.body);
    try { if (await driver.isKeyboardShown()) await driver.hideKeyboard(); } catch {}
  }
  await driver.back();
  await sleep(2500);
  await ensureMain("attach-saved");
  const t = await tapSync("attach");
  const first = await pollMarker(A.body, t, 180000);
  const o = await waitOutcome(90000);
  const items = await listing();
  const resources = items.filter((i) => i.type === "4");
  note(`G-ATTACH first-visible=${String(first)}ms outcome=${JSON.stringify(o)} type4-items=${resources.length}`);
  save("attach-listing.json", JSON.stringify(items.map(({ text, ...r }) => r), null, 2));
  for (const r of resources) {
    const blob = await get(davUrl(ROOT_URL, `.resource/${r.id}`), auth);
    const got = sha256(Buffer.from(blob.body));
    note(`G-ATTACH resource ${r.id} blob-status=${blob.status} bytes=${blob.body.length} sha256-match=${got === expected}`);
  }
  save("attach-s-logcat.txt", scrub(logcatNow()));
});

await step("close session", async () => { if (driver) await driver.deleteSession(); });
try { rmSync(FILE_PATH, { force: true }); } catch {}
note(`round8 done stepOk=${JSON.stringify(stepOk)}`);
save("s9-logcat-final.txt", scrub(logcatNow()));
