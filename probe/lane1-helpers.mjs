// Shared helpers for the Lane 1 probe rounds (chore/2026-11-29-p3-lane1-live-probe only, never merged).
// Pure plumbing: adb wrappers, raw GET proof, page-source parsing, permission-dialog clearing, row and menu helpers.
// Every tap uses a selector observed in an earlier dump. Credentials are never printed.
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { Evidence } from "../dist-test/src/fixtures/evidence.js";
import { NEXTCLOUD_ORIGIN_FROM_RUNNER } from "../dist-test/wdio.conf.js";
import { findSecretNames } from "../dist-test/src/oracles/secret-scan.js";

export const ROOT = process.cwd();
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function makeLog(artDir) {
  mkdirSync(artDir, { recursive: true });
  const file = join(artDir, "probe-log.txt");
  const note = (line) => {
    appendFileSync(file, `${line}\n`);
    console.log(line);
  };
  return { note, ev: new Evidence(artDir), artDir };
}

export function adbRun(args, timeoutMs = 90_000) {
  const r = spawnSync("adb", args, { encoding: "utf8", timeout: timeoutMs, maxBuffer: 256 * 1024 * 1024 });
  return { code: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() };
}
export const sh = (cmd) => adbRun(["shell", cmd]);
export const back = () => sh("input keyevent 4");

// Raw HTTP GET from inside the emulator. "ok" only for an HTTP/1.x 200 answer. The output is printed, never hidden.
export function makeEmulatorGet(origin = "10.0.2.2:8080") {
  const reqLocal = join(ROOT, ".cache", "lane1-status-req.txt");
  mkdirSync(join(ROOT, ".cache"), { recursive: true });
  writeFileSync(reqLocal, `GET /status.php HTTP/1.0\r\nHost: ${origin}\r\nConnection: close\r\n\r\n`);
  adbRun(["push", reqLocal, "/data/local/tmp/status-req.txt"]);
  return function emulatorGet() {
    const r = sh("toybox nc -w 5 10.0.2.2 8080 < /data/local/tmp/status-req.txt; echo rc=$?");
    const firstLine = r.out.split("\n").find((l) => /HTTP\//.test(l)) ?? "";
    return { ok: /HTTP\/1\.[01] 200/.test(r.out), firstLine: firstLine.trim(), raw: r.out.slice(0, 300) };
  };
}
export async function pollGet(emulatorGet, expectOk, timeoutMs) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeoutMs) {
    last = emulatorGet();
    if (last.ok === expectOk) return { reached: true, ms: Date.now() - start, last };
    await sleep(3000);
  }
  return { reached: false, ms: Date.now() - start, last };
}

// Appium's page source names each element by its class (<android.widget.FrameLayout ...>), not <node>.
export function parseNodes(xml) {
  const out = [];
  for (const m of xml.matchAll(/<([\w.$]+)\s([^>]*?)\/?>/g)) {
    if (m[1] === "hierarchy") continue;
    const a = {};
    for (const kv of m[2].matchAll(/([\w-]+)="([^"]*)"/g)) a[kv[1]] = kv[2];
    out.push(a);
  }
  return out;
}
export function summarize(xml) {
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
export function centerOf(bounds) {
  const m = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(bounds);
  if (m === null) return undefined;
  return { x: Math.round((Number(m[1]) + Number(m[3])) / 2), y: Math.round((Number(m[2]) + Number(m[4])) / 2) };
}

export function makeSnap(driver, log) {
  return async function snap(label) {
    const xml = await driver.getPageSource();
    await log.ev.capture(label, xml);
    writeFileSync(join(log.artDir, `nodes-${label}.json`), JSON.stringify(summarize(xml), null, 1));
    return xml;
  };
}

// Dump first, then tap the first node whose text or description matches; the tap point is that node's centre.
export function makeTapMatching(snap, log) {
  return async function tapMatching(label, regex) {
    const xml = await snap(`${label}-before`);
    const hit = summarize(xml).find((n) => regex.test(n.text) || regex.test(n.desc));
    log.note(`[${label}] match ${String(regex)} -> ${hit ? JSON.stringify(hit) : "NO MATCH"}`);
    if (hit === undefined) return false;
    const c = centerOf(hit.bounds);
    if (c === undefined) return false;
    sh(`input tap ${c.x} ${c.y}`);
    await sleep(1500);
    return true;
  };
}

// Permission dialogs seen in rounds 2 to 4, cleared one at a time by observed resource id (at most four).
export async function clearPermissionDialogs(driver, log) {
  const denyIds = ["com.android.permissioncontroller:id/permission_deny_button", "android:id/button3"];
  for (let i = 0; i < 4; i += 1) {
    const cur = await driver.getPageSource();
    const denyId = denyIds.find((id) => cur.includes(`resource-id="${id}"`));
    if (denyId === undefined) break;
    await driver.$(`android=new UiSelector().resourceId("${denyId}")`).click();
    log.note(`[relaunch] permission dialog ${String(i + 1)}: tapped ${denyId} (id from dump)`);
    await sleep(2000);
  }
}

// Row locator: the Filename resource id (capital F, round 7 dump) with the exact name. Never a search.
export function filenameRowSelector(name) {
  return `android=new UiSelector().resourceId("com.nextcloud.client:id/Filename").text("${name}")`;
}
export async function scrollToRow(driver, log, name, label) {
  sh("input swipe 160 200 160 480 400");
  await sleep(3000);
  for (let i = 0; i < 10; i += 1) {
    if (await (await driver.$(filenameRowSelector(name))).isExisting()) {
      log.note(`[${label}] row found after ${String(i)} scroll(s)`);
      return true;
    }
    sh("input swipe 160 500 160 220 400");
    await sleep(1500);
  }
  log.note(`[${label}] row NOT found after 10 scrolls`);
  return false;
}

// Node-level helpers over a dump: the per-row overflow button ("More menu") that sits on the same row as a name.
export function overflowButtonForRow(nodes, name) {
  const row = nodes.find((n) => n.rid === "com.nextcloud.client:id/Filename" && n.text === name);
  if (row === undefined) return undefined;
  const rc = centerOf(row.bounds);
  if (rc === undefined) return undefined;
  const candidates = nodes.filter((n) => /More menu/.test(n.desc) && n.bounds !== "");
  return candidates
    .map((n) => ({ n, c: centerOf(n.bounds) }))
    .filter((x) => x.c !== undefined && Math.abs(x.c.y - rc.y) <= 40)
    .sort((a, b) => b.c.x - a.c.x)[0]?.n;
}

export function scanArtifacts(dir, secrets) {
  const hits = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) hits.push(...scanArtifacts(path, secrets));
    else {
      for (const n of findSecretNames(new Uint8Array(readFileSync(path)), secrets)) hits.push(`${entry}:${n}`);
    }
  }
  return hits;
}

export function logcatRedacted(artDir) {
  const logcat = adbRun(["logcat", "-d", "-v", "time"]).out;
  writeFileSync(
    join(artDir, "logcat-redacted.txt"),
    logcat
      .split("\n")
      .filter((line) => !/password|token|secret|authorization/i.test(line))
      .join("\n"),
    "utf8",
  );
}

export { NEXTCLOUD_ORIGIN_FROM_RUNNER, randomBytes };

// ---- Round 10+ helpers: server staging area (runner side, not through the emulator) and the local-browser upload.
// Round 9 bug fixed here: an empty observed list must not be labelled as a chunk branch.
export function parseDav(text) {
  return text.split("<d:response>").slice(1).map((chunk) => ({
    href: (/<d:href>([^<]+)<\/d:href>/.exec(chunk) ?? [])[1] ?? "",
    len: Number((/<d:getcontentlength>(\d+)<\/d:getcontentlength>/.exec(chunk) ?? [])[1] ?? -1),
  }));
}

// One staging snapshot: the transfer directories under uploads/<user>/ and the chunk entries inside each.
export async function stagingSnapshot(origin, user, auth, propfind) {
  const base = `${origin}/remote.php/dav/uploads/${user}/`;
  const basePath = new URL(base).pathname.replace(/\/+$/, "");
  const top = await propfind(base, auth);
  const dirs = parseDav(Buffer.from(top.body).toString("utf8"))
    .map((e) => e.href)
    .filter((h) => h.replace(/\/+$/, "") !== basePath);
  const chunks = [];
  for (const d of dirs) {
    const sub = await propfind(`${origin}${d}`, auth);
    for (const e of parseDav(Buffer.from(sub.body).toString("utf8"))) {
      if (e.href.replace(/\/+$/, "") === d.replace(/\/+$/, "")) continue;
      chunks.push({ name: e.href.split("/").filter(Boolean).pop() ?? "", len: e.len });
    }
  }
  return { status: top.status, dirs: dirs.length, chunks };
}

// Opens the local browser through the FAB, navigates to Download, picks the file and taps the Upload button by id.
export async function uploadFromDownload(driver, snap, tapMatching, fileName, note) {
  sh("input swipe 160 200 160 480 400");
  await sleep(2500);
  const fab = await driver.$('android=new UiSelector().resourceId("com.nextcloud.client:id/fab_main")');
  await fab.click();
  await sleep(1500);
  const item = await driver.$('android=new UiSelector().resourceId("com.nextcloud.client:id/menu_upload_files")');
  await item.click();
  note("[upload] tapped menu_upload_files (id from dump)");
  await sleep(2500);
  await snap("upload-local-browser");
  await tapMatching("upload-open-download", /^Download$/);
  await tapMatching("upload-pick-file", new RegExp(fileName.replace(/\./g, "\\.")));
  await snap("upload-after-pick");
  const confirm = await driver.$('android=new UiSelector().resourceId("com.nextcloud.client:id/upload_files_btn_upload")');
  const exists = await confirm.isExisting();
  note(`[upload] upload button (id upload_files_btn_upload) exists=${exists}`);
  if (exists) await confirm.click();
  await sleep(1500);
  return exists;
}

// Round 12+: the app's chunked-upload transfer id is in the logcat as "REQUEST MKCOL /remote.php/dav/uploads/<user>/<id>".
// The uploads root answers 405 to PROPFIND (round 10), so the transfer directory is read by its id.
export function currentTransferId(user) {
  const text = adbRun(["logcat", "-d", "-v", "time"]).out;
  const ids = [...text.matchAll(new RegExp(`REQUEST MKCOL /remote\\.php/dav/uploads/${user}/([0-9a-f]{16,64})`, "g"))].map((m) => m[1]);
  return ids.length > 0 ? ids[ids.length - 1] : undefined;
}

// Staging snapshot of one transfer directory: the chunk entries and their lengths (or 404 before the MKCOL).
export async function transferSnapshot(origin, user, id, auth, propfind) {
  const dir = `${origin}/remote.php/dav/uploads/${user}/${id}/`;
  const r = await propfind(dir, auth);
  const chunks =
    r.status === 207
      ? parseDav(Buffer.from(r.body).toString("utf8"))
          .filter((e) => !e.href.replace(/\/+$/, "").endsWith(id))
          .map((e) => ({ name: e.href.split("/").filter(Boolean).pop() ?? "", len: e.len }))
      : [];
  return { status: r.status, chunks };
}
