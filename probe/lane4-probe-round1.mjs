// PROBE ONLY (never merged). Round 1 recon for Lane 4: cold start, Lane 0 WebDAV route, one note through the UI,
// sync, server listing and item files, network-cut matrix, SQLite access matrix, Doze primitive matrix.
// Every step is wrapped: a failing step is recorded and the round continues. No credential value is written anywhere.
import { mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { remote } from "webdriverio";
import { readHarnessSecrets } from "../dist/src/fixtures/harness-secrets.js";
import { Evidence } from "../dist/src/fixtures/evidence.js";
import {
  selectWebDav, fillWebDavSettings, saveAndVerify, JOPLIN_WEBDAV_URL_FROM_EMULATOR,
} from "../dist/src/page-objects/joplin/webdav-settings.page.js";
import { basicAuthorization, ownerFilesBase, davUrl, propfindDepth1, get, OWNER_USER } from "../dist/src/oracles/webdav.js";
import { APPIUM, JOPLIN_APP, sessionCapabilities } from "../dist/wdio.conf.js";

const ROOT = process.cwd();
const ART = join(ROOT, "artifacts", "lane4-probe", "round1");
mkdirSync(ART, { recursive: true });
const ev = new Evidence(join(ART, "ui"));
const LOG = join(ART, "round1-notes.txt");
const note = (line) => appendFileSync(LOG, `${new Date().toISOString()} ${line}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const suffix = randomBytes(4).toString("hex");
const TITLE = `l4-probe-${suffix}`;
const BODY = `l4 probe body ${suffix}`;

function sh(cmd, timeout = 30000) {
  try {
    return { ok: true, out: execFileSync("adb", ["shell", cmd], { encoding: "utf8", timeout }) };
  } catch (e) {
    return { ok: false, out: String(e.stdout ?? "") + String(e.stderr ?? "") };
  }
}
function host(args, timeout = 30000) {
  try {
    return { ok: true, out: execFileSync("adb", args, { encoding: "utf8", timeout }) };
  } catch (e) {
    return { ok: false, out: String(e.stdout ?? "") + String(e.stderr ?? "") };
  }
}
function save(name, text) {
  writeFileSync(join(ART, name), text, "utf8");
}
async function step(label, fn) {
  note(`STEP ${label} begin`);
  try {
    const r = await fn();
    note(`STEP ${label} ok`);
    return r;
  } catch (e) {
    note(`STEP ${label} FAILED: ${e?.message ?? e}`);
    return undefined;
  }
}

// Raw HTTP GET from the emulator. Prints the result so an empty answer is visible (Lane 0 round 1 trap).
function guestProbe(tag) {
  const cmd =
    "printf 'GET /status.php HTTP/1.0\\r\\nHost: 10.0.2.2:8080\\r\\n\\r\\n' | nc -w 5 10.0.2.2 8080; echo EXIT=$?";
  const r = sh(cmd, 20000);
  return `[${tag}] ok=${r.ok}\n${r.out}`;
}

const secrets = readHarnessSecrets(ROOT);
const auth = basicAuthorization(OWNER_USER, secrets.ownerPassword);
const filesBase = ownerFilesBase("http://127.0.0.1:8080");
const JOPLIN_ROOT = davUrl(filesBase, "Joplin");

// ---- S0: environment ----
{
  const lines = [
    `ro.build.type=${sh("getprop ro.build.type").out.trim()}`,
    `ro.build.version.release=${sh("getprop ro.build.version.release").out.trim()}`,
    `ro.product.cpu.abi=${sh("getprop ro.product.cpu.abi").out.trim()}`,
    `id=${sh("id").out.trim()}`,
    `joplin pm path: ${sh("pm path net.cozic.joplin").out.trim()}`,
    `default_input_method=${sh("settings get secure default_input_method").out.trim()}`,
  ];
  save("00-env.txt", lines.join("\n") + "\n");
}

let driver;
await step("S1 open Joplin session", async () => {
  driver = await remote({
    hostname: APPIUM.hostname,
    port: APPIUM.port,
    path: APPIUM.path,
    logLevel: "warn",
    capabilities: sessionCapabilities(JOPLIN_APP),
  });
});

// ---- S2: configure WebDAV (Lane 0 route, unchanged) ----
await step("S2 configure WebDAV", async () => {
  await selectWebDav(driver, ev);
  await fillWebDavSettings(driver, ev, JOPLIN_WEBDAV_URL_FROM_EMULATOR, OWNER_USER, secrets.ownerPassword);
  await saveAndVerify(driver, ev, JOPLIN_WEBDAV_URL_FROM_EMULATOR, OWNER_USER);
});

// ---- S3: new note through the UI ----
await step("S3 new note", async () => {
  await driver.back().catch(() => undefined);
  await sleep(2000);
  await ev.capture("before-fab", await driver.getPageSource());
  const fab = await driver.$('android=new UiSelector().description("Add new")');
  await fab.waitForExist({ timeout: 30000 });
  await ev.capture("before-tap-add-new", await driver.getPageSource());
  ev.log("tap Add new (content-desc, resource-id fab)");
  await fab.click();
  await sleep(3000);
  const editorXml = await ev.capture("editor-after-add-new", await driver.getPageSource());
  const edits = await driver.$$('android=new UiSelector().className("android.widget.EditText")');
  note(`editor EditText count=${edits.length}`);
  if (edits.length >= 1) {
    await ev.capture("editor-before-title", await driver.getPageSource());
    await edits[0].setValue(TITLE);
    try { if (await driver.isKeyboardShown()) await driver.hideKeyboard(); } catch {}
  }
  const after = await driver.$$('android=new UiSelector().className("android.widget.EditText")');
  if (after.length >= 2) {
    await after[1].setValue(BODY);
    try { if (await driver.isKeyboardShown()) await driver.hideKeyboard(); } catch {}
  }
  await ev.capture("editor-after-typing", await driver.getPageSource());
  note(`editor xml length=${editorXml.length}`);
  // Attach candidates, recorded only (no tap in round 1).
  const src = await driver.getPageSource();
  const attachHits = [...src.matchAll(/<[^>]*(?:content-desc|resource-id)="([^"]*(?:ttach|ile|hare|ore)[^"]*)"[^>]*>/gi)].map((m) => m[1]);
  note(`attach/menu candidates: ${JSON.stringify(attachHits)}`);
  await driver.back();
  await sleep(2500);
  await ev.capture("list-after-back", await driver.getPageSource());
});

// ---- S4: confirm the note is on the list ----
await step("S4 note on list", async () => {
  const src = await driver.getPageSource();
  note(`list contains title=${src.includes(TITLE)} contains body-less=${src.includes(TITLE)}`);
});

// ---- S5: sync via the drawer (x-shift check recorded) ----
await step("S5 sync", async () => {
  await sh("logcat -c");
  const sidebar = await driver.$('android=new UiSelector().description("Sidebar")');
  await ev.capture("before-sidebar", await driver.getPageSource());
  await sidebar.click();
  await sleep(2000);
  const drawerSrc = await ev.capture("drawer-open", await driver.getPageSource());
  const shifted = /bounds="\[(\d+),\d+\]\[\d+,\d+\]"[^>]*content-desc="1\. Welcome/.test(drawerSrc) ||
    /content-desc="1\. Welcome[^"]*"[^>]*bounds="\[(\d+),/.test(drawerSrc);
  note(`drawer x-shift check raw=${shifted}`);
  const sync = await driver.$('android=new UiSelector().description("Synchronize")');
  await sync.click();
  const started = Date.now();
  let finished = false;
  while (Date.now() - started < 240000) {
    const log = host(["logcat", "-d", "-s", "ReactNativeJS:I", "ReactNativeJS:D", "ReactNativeJS:W", "ReactNativeJS:E"], 20000).out;
    if (/Sync: finished/.test(log)) { finished = true; break; }
    await sleep(3000);
  }
  note(`sync finished=${finished} elapsedMs=${Date.now() - started}`);
  await sleep(2000);
  await ev.capture("after-sync", await driver.getPageSource());
});

// ---- S6: server oracle ----
await step("S6 server listing and item files", async () => {
  const listing = await propfindDepth1(JOPLIN_ROOT, auth);
  save("server-propfind-root.xml", Buffer.from(listing.body).toString("utf8"));
  note(`PROPFIND root status=${listing.status}`);
  const hrefs = [...Buffer.from(listing.body).toString("utf8").matchAll(/<d:href>([^<]+)<\/d:href>/g)].map((m) => decodeURIComponent(m[1]));
  for (const href of hrefs) {
    const name = href.split("/").filter(Boolean).pop();
    if (!name || !/\.(md|json)$/.test(name)) continue;
    const r = await get(davUrl(JOPLIN_ROOT, name), auth);
    save(`server-item-${name}`, Buffer.from(r.body).toString("utf8"));
    note(`GET ${name} status=${r.status} bytes=${r.body.length}`);
  }
});

// ---- S7: network-cut matrix (guest probe before, during, after each primitive) ----
const netMatrix = [
  ["airplane-cmd", "cmd connectivity airplane-mode enable", "cmd connectivity airplane-mode disable"],
  ["wifi-svc", "svc wifi disable", "svc wifi enable"],
  ["data-svc", "svc data disable", "svc data enable"],
  ["airplane-settings", "settings put global airplane_mode_on 1 && am broadcast -a android.intent.action.AIRPLANE_MODE --ez state true", "settings put global airplane_mode_on 0 && am broadcast -a android.intent.action.AIRPLANE_MODE --ez state false"],
];
await step("S7 network matrix", async () => {
  const out = [];
  for (const [name, cut, restore] of netMatrix) {
    try {
      out.push(`== ${name}\n${guestProbe("before")}`);
      const c = sh(cut);
      out.push(`cut cmd ok=${c.ok}: ${c.out.trim()}`);
      await sleep(3000);
      out.push(guestProbe("during"));
    } finally {
      const r = sh(restore);
      out.push(`restore ok=${r.ok}: ${r.out.trim()}`);
      await sleep(4000);
      out.push(guestProbe("after-restore"));
    }
  }
  out.push(`emu network status (host): ${host(["emu", "network", "status"]).out.trim()}`);
  save("07-network-matrix.txt", out.join("\n\n") + "\n");
});

// ---- S8: SQLite access matrix ----
await step("S8 sqlite access matrix", async () => {
  const out = [];
  out.push(`adb root: ${host(["root"]).out.trim()}`);
  await sleep(2000);
  out.push(`adb shell id: ${sh("id").out.trim()}`);
  out.push(`ls databases: ${sh("ls -la /data/data/net.cozic.joplin/databases/").out.trim()}`);
  out.push(`run-as id: ${sh("run-as net.cozic.joplin id").out.trim()}`);
  out.push(`run-as ls: ${sh("run-as net.cozic.joplin ls -la databases").out.trim()}`);
  out.push(`toybox sqlite3: ${sh("which sqlite3 || echo none").out.trim()}`);
  save("08-sqlite-matrix.txt", out.join("\n") + "\n");
});

// ---- S9: Doze primitive matrix (each output recorded; restore in finally) ----
await step("S9 doze matrix", async () => {
  const out = [];
  const run = (label, cmd) => out.push(`$ ${label}\n${sh(cmd).out.trim()}`);
  try {
    run("deviceidle get deep", "dumpsys deviceidle get deep");
    run("deviceidle get light", "dumpsys deviceidle get light");
    run("enable deep", "dumpsys deviceidle enable deep");
    run("force-idle", "cmd deviceidle force-idle");
    run("get deep after force-idle", "dumpsys deviceidle get deep");
    run("unforce", "cmd deviceidle unforce");
    run("force-idle light", "cmd deviceidle force-idle light");
    run("get light after force-idle light", "dumpsys deviceidle get light");
    run("unforce again", "cmd deviceidle unforce");
    run("battery unplug", "dumpsys battery unplug");
    run("deviceidle step", "cmd deviceidle step deep");
    run("get deep after step", "dumpsys deviceidle get deep");
    run("set-inactive true", "am set-inactive net.cozic.joplin true");
    run("get-inactive", "am get-inactive net.cozic.joplin");
    run("usagestats joplin", "dumpsys usagestats | grep -i joplin | head -5");
  } finally {
    run("restore unforce", "cmd deviceidle unforce");
    run("restore battery", "dumpsys battery reset");
    run("restore set-inactive", "am set-inactive net.cozic.joplin false");
  }
  save("09-doze-matrix.txt", out.join("\n\n") + "\n");
});

// ---- S10: logcat ----
await step("S10 logcat", async () => {
  const full = host(["logcat", "-d"], 60000).out;
  save("10-logcat-full.txt", full.split("\n").filter((l) => !/password|token|secret|authorization/i.test(l)).join("\n"));
});

await step("S11 close session", async () => {
  if (driver) await driver.deleteSession();
});
note("round1 done");
