// PROBE ONLY (never merged). Shared helpers for the spike probe scripts (ot, af, ex).
// Imports come from dist/ (run `npm run build` first). Nothing here prints a credential value.
import { mkdirSync, writeFileSync, appendFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { remote } from "webdriverio";
import { Evidence } from "../dist/src/fixtures/evidence.js";
import { APPIUM, sessionCapabilities } from "../dist/wdio.conf.js";

export const ROOT = process.cwd();
export const RUN_ID = process.env.GITHUB_RUN_ID ?? "local";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

/** Every script calls this right after its imports: `PROBE_DRY=1 node probe/<lane>-probe.mjs` proves the imports resolve. */
export function dryExit(name) {
  if (process.env.PROBE_DRY === "1") {
    console.log(`dry run ok (${name})`);
    process.exit(0);
  }
}

// ---------- adb ----------
export function adbRaw(args, timeoutMs = 60000) {
  try {
    const out = execFileSync("adb", args, { timeout: timeoutMs, maxBuffer: 256 * 1024 * 1024 });
    return { ok: true, out };
  } catch (e) {
    return { ok: false, out: Buffer.concat([Buffer.from(e.stdout ?? ""), Buffer.from(e.stderr ?? "")]) };
  }
}
export function adbText(args, timeoutMs) {
  const r = adbRaw(args, timeoutMs);
  return { ok: r.ok, out: r.out.toString("utf8") };
}
export const sh = (cmd, timeoutMs) => adbText(["shell", cmd], timeoutMs);
export const scrub = (t) =>
  t.split("\n").filter((l) => !/password|token|secret|authorization|cookie/i.test(l)).join("\n");

/** True if logcat shows a crash or ANR of the package since the last `logcat -c`. */
export function crashCheck(pkg) {
  const lines = adbText(["logcat", "-d"], 60000).out.split("\n");
  const crash = lines.some((l, i) => /FATAL EXCEPTION/.test(l) && lines.slice(i, i + 5).some((x) => x.includes(`Process: ${pkg}`)));
  const anr = lines.some((l) => /ANR in /.test(l) && l.includes(pkg));
  return { crash, anr };
}
export const clearLogcat = () => adbRaw(["logcat", "-c"]);

// ---------- page source ----------
const ENT = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&#10;": "\n", "&#13;": "\r" };
const decode = (s) => s.replace(/&(amp|lt|gt|quot|apos|#10|#13);/g, (m) => ENT[m] ?? m);

/** Parses the UiAutomator2 page source into plain objects (no XML library needed). */
export function parseNodes(xml) {
  const nodes = [];
  for (const m of xml.matchAll(/<(?!\/|\?|hierarchy)([A-Za-z0-9_.$]+)\b([^>]*?)\/?>/g)) {
    const attrs = {};
    for (const a of m[2].matchAll(/([A-Za-z][A-Za-z0-9_-]*)="([^"]*)"/g)) attrs[a[1]] = decode(a[2]);
    const b = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(attrs.bounds ?? "");
    nodes.push({
      cls: attrs.class ?? m[1],
      pkg: attrs.package ?? "",
      id: attrs["resource-id"] ?? "",
      text: attrs.text ?? "",
      desc: attrs["content-desc"] ?? "",
      clickable: attrs.clickable === "true",
      scrollable: attrs.scrollable === "true",
      password: attrs.password === "true",
      boundsRaw: attrs.bounds ?? "",
      bounds: b ? [Number(b[1]), Number(b[2]), Number(b[3]), Number(b[4])] : null,
    });
  }
  return nodes;
}
export const nameOf = (n) => (n.text !== "" ? n.text : n.desc);
export const area = (n) => (n.bounds ? Math.max(0, n.bounds[2] - n.bounds[0]) * Math.max(0, n.bounds[3] - n.bounds[1]) : 0);
export const names = (xml, cap = 80) => [...new Set(parseNodes(xml).map(nameOf).filter((s) => s !== ""))].slice(0, cap);
export const fingerprint = (xml) => names(xml, 400).sort();
export const hasText = (xml, re) => parseNodes(xml).some((n) => re.test(n.text) || re.test(n.desc));
export const byId = (id) => (n) => n.id.includes(id);
export const byName = (re) => (n) => re.test(n.text) || re.test(n.desc);
export const firstEdit = () => (n) => /EditText/.test(n.cls);
export const isInteractive = (n) => n.clickable || /EditText/.test(n.cls);

/** Interactive nodes with area, split into named and unnamed (for SP-2). */
export function interactiveStats(xml) {
  const inter = parseNodes(xml).filter((n) => isInteractive(n) && area(n) > 0 && !n.scrollable);
  const unnamed = inter.filter((n) => nameOf(n) === "");
  return { interactive: inter.length, named: inter.length - unnamed.length, unnamed: unnamed.map((n) => `${n.cls} ${n.boundsRaw}`).slice(0, 30) };
}

// ---------- lane recorder ----------
export class Lane {
  constructor(name) {
    this.name = name;
    this.dir = join(ROOT, "artifacts", "p3-probe", name);
    mkdirSync(this.dir, { recursive: true });
    this.ev = new Evidence(join(this.dir, "ui"));
    this.results = [];
  }
  note(line) {
    appendFileSync(join(this.dir, "notes.txt"), `${new Date().toISOString()} ${line}\n`);
    console.log(line);
  }
  save(file, text) {
    writeFileSync(join(this.dir, file), text, "utf8");
  }
  /** status: PASS | FAIL | PARTIAL | NOT_REACHED | INFO | SCRIPT_ERROR | NOT_RUN. facts must hold no secret value. */
  rec(id, status, facts = {}, note = "") {
    this.results = this.results.filter((r) => r.id !== id);
    this.results.push({ id, status, facts, note, at: new Date().toISOString() });
    this.save("results.json", JSON.stringify({ lane: this.name, runId: RUN_ID, results: this.results }, null, 2));
    this.note(`RESULT ${id} ${status} ${note}`);
  }
  status(id) {
    return this.results.find((r) => r.id === id)?.status;
  }
  async dump(driver, label) {
    return this.ev.capture(label, await driver.getPageSource());
  }
}

/** Runs a check. A blocker with FAIL or NOT_REACHED makes this check NOT_REACHED. A thrown error is SCRIPT_ERROR, not a verdict. */
export async function guard(L, id, blockers, fn) {
  const blocked = blockers.find((b) => ["FAIL", "NOT_REACHED"].includes(L.status(b)));
  if (blocked) return L.rec(id, "NOT_REACHED", { blocker: blocked }, `blocked by ${blocked}`);
  try {
    await fn();
  } catch (e) {
    if (L.status(id) === undefined) L.rec(id, "SCRIPT_ERROR", { error: String(e?.message ?? e).slice(0, 300) }, "script error, not a product verdict");
  }
}

// ---------- Appium ----------
/** `extra` overrides capabilities, for example { "appium:autoLaunch": false } so the probe controls the first launch. */
export function openSession(app, extra = {}) {
  return remote({ ...APPIUM, logLevel: "warn", capabilities: { ...sessionCapabilities(app), ...extra } });
}

export function tapNode(n) {
  if (!n?.bounds) throw new Error("tapNode: node has no bounds");
  const x = Math.round((n.bounds[0] + n.bounds[2]) / 2);
  const y = Math.round((n.bounds[1] + n.bounds[3]) / 2);
  sh(`input tap ${x} ${y}`);
}

/** Dumps, finds the first node matching, taps it. Returns { xml, node } (node is null when nothing matched). */
export async function tapMatching(L, driver, label, matcher, waitMs = 1500) {
  const xml = await L.dump(driver, label);
  const node = parseNodes(xml).find(matcher) ?? null;
  if (node) {
    tapNode(node);
    L.note(`tap ${label}: "${nameOf(node) || node.id}"`);
    await sleep(waitMs);
  } else L.note(`tap ${label}: nothing matched`);
  return { xml, node };
}

const KEYS = { "-": [69], ".": [56], "@": [77], "/": [76], ":": ["S", 74], _: ["S", 69] };
function typeKeys(text) {
  for (const ch of text) {
    if (/[a-z]/.test(ch)) sh(`input keyevent ${29 + ch.charCodeAt(0) - 97}`);
    else if (/[A-Z]/.test(ch)) sh(`input keycombination 59 ${29 + ch.charCodeAt(0) - 65}`);
    else if (/[0-9]/.test(ch)) sh(`input keyevent ${7 + Number(ch)}`);
    else if (KEYS[ch]) KEYS[ch][0] === "S" ? sh(`input keycombination 59 ${KEYS[ch][1]}`) : sh(`input keyevent ${KEYS[ch][0]}`);
    else throw new Error("typeKeys: character outside the supported set");
  }
}
/** Taps the node, clears it, types `text` (first with `input text`, then key by key if the field does not show it). */
export async function typeInto(L, driver, label, node, text, secret = false) {
  if (!/^[A-Za-z0-9@._:/-]+$/.test(text)) throw new Error("typeInto: text outside the supported set");
  const shown = secret ? `<${text.length} chars hidden>` : text;
  let method = "input-text";
  for (const attempt of [0, 1]) {
    tapNode(node);
    await sleep(600);
    sh("input keycombination 113 29"); // CTRL+A
    sh("input keyevent 67"); // DEL
    if (attempt === 0) adbRaw(["shell", "input", "text", text]);
    else {
      method = "key-events";
      typeKeys(text);
    }
    await sleep(600);
    const after = parseNodes(await driver.getPageSource()).find((n) => n.boundsRaw === node.boundsRaw);
    const ok = after && (secret ? after.text.length === text.length : after.text === text);
    if (ok) {
      L.note(`typed into ${label}: ${shown} via ${method} (verified)`);
      return { method, verified: true };
    }
  }
  L.note(`typed into ${label}: ${shown} via ${method} (NOT verified)`);
  return { method, verified: false };
}

// ---------- files and HTTP ----------
export function readBadging(path) {
  const t = readFileSync(path, "utf8");
  const pick = (re) => (re.exec(t) ?? [])[1] ?? null;
  return {
    pkg: pick(/^package: name='([^']*)'/m),
    versionName: pick(/versionName='([^']*)'/),
    activity: pick(/^launchable-activity: name='([^']*)'/m),
    permissions: [...t.matchAll(/^uses-permission: name='([^']*)'/gm)].map((m) => m[1]),
    nativeCode: pick(/^native-code: (.*)$/m),
  };
}
export function readSeedJson(product) {
  const file = join(ROOT, "node_modules", "qa-portfolio-harness", ".harness", product, "seed.json");
  if (!existsSync(file)) throw new Error(`seed file for ${product} not found`);
  const seed = JSON.parse(readFileSync(file, "utf8"));
  if (seed.version !== 1 || seed.product !== product) throw new Error(`seed file for ${product} has an unexpected header`);
  return seed;
}
/** fetch wrapper that returns status and parsed JSON (or null). Never logs a body. */
export async function http(method, url, { headers = {}, body } = {}) {
  const res = await fetch(url, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json, setCookie: res.headers.getSetCookie?.() ?? [] };
}
export const keysOf = (o) => (o && typeof o === "object" ? Object.keys(o) : []);

// ---------- rescue helpers (bounded polls, focus, logcat, system dialogs) ----------
/** Polls `fn` every intervalMs until it returns a truthy value or timeoutMs passes. Returns the last observation. Never unbounded. */
export async function pollUntil(fn, { timeoutMs, intervalMs = 2000 }) {
  const started = Date.now();
  let last = null;
  for (;;) {
    last = await fn();
    if (last) return { ok: true, value: last, elapsedMs: Date.now() - started };
    if (Date.now() - started + intervalMs >= timeoutMs) return { ok: false, value: last, elapsedMs: Date.now() - started };
    await sleep(intervalMs);
  }
}

const COMP = /([A-Za-z][A-Za-z0-9_.]*)\/([A-Za-z0-9_.$]+)/;
const compOf = (line) => {
  const m = COMP.exec(line ?? "");
  return m ? { pkg: m[1], activity: m[2] } : null;
};
const lineWith = (text, re) => text.split("\n").find((l) => re.test(l)) ?? "";

/** Reads which package and activity are in front. Saves both raw dumps to dumpsys-<label>-{window,activity}.txt under `dir`. */
export function focusedApp(dir, label) {
  mkdirSync(dir, { recursive: true });
  const win = sh("dumpsys window windows", 60000).out;
  const act = sh("dumpsys activity activities", 60000).out;
  writeFileSync(join(dir, `dumpsys-${label}-window.txt`), win, "utf8");
  writeFileSync(join(dir, `dumpsys-${label}-activity.txt`), act, "utf8");
  const focusLine = lineWith(win, /mCurrentFocus=/);
  const focusedAppLine = lineWith(win, /mFocusedApp=/);
  const resumedLine = lineWith(act, /topResumedActivity=|mResumedActivity/);
  const focus = compOf(focusLine) ?? compOf(resumedLine) ?? compOf(focusedAppLine);
  return {
    pkg: focus?.pkg ?? null,
    activity: focus?.activity ?? null,
    mCurrentFocus: focusLine.trim().slice(0, 240),
    mFocusedApp: focusedAppLine.trim().slice(0, 240),
    resumed: resumedLine.trim().slice(0, 240),
  };
}

/** Takes logcat -c once, before a launch (call this, then launch). */
export const logcatBeforeLaunch = () => clearLogcat();

/** Saves the full logcat, a package-filtered file (pid first, package name as fallback) and the crash buffer. Returns the file names and the app pid. */
export async function grabLogcat(dir, label, pkg) {
  mkdirSync(dir, { recursive: true });
  const full = adbText(["logcat", "-d", "-v", "threadtime"], 120000).out;
  writeFileSync(join(dir, `logcat-${label}.txt`), full, "utf8");
  const crash = adbText(["logcat", "-b", "crash", "-d", "-v", "threadtime"], 60000).out;
  writeFileSync(join(dir, `logcat-${label}-crash.txt`), crash, "utf8");
  const pidPoll = await pollUntil(() => sh(`pidof ${pkg}`).out.trim().split(/\s+/)[0] || null, { timeoutMs: 20000, intervalMs: 2000 });
  let app = "";
  let how = "";
  if (pidPoll.ok) {
    app = adbText(["logcat", "-d", "-v", "threadtime", `--pid=${pidPoll.value}`], 120000).out;
    how = "pid";
  }
  if (app === "") {
    app = full.split("\n").filter((l) => l.includes(pkg)).join("\n");
    how = how === "" ? "package-grep (process absent)" : "package-grep (pid log empty)";
  }
  writeFileSync(join(dir, `logcat-${label}-app.txt`), app, "utf8");
  return { pid: pidPoll.ok ? pidPoll.value : null, how, fullLines: full.split("\n").length, appLines: app.split("\n").length, crashLines: crash.split("\n").length };
}
export const lastLines = (file, n) => {
  try {
    return readFileSync(file, "utf8").split("\n").slice(-n);
  } catch {
    return [];
  }
};

const DENY = /^(deny|don.?t allow|not now)$/i;
const ALLOWISH = /^(allow|while using the app)$/i;
const SYSTEM_PKG = /permissioncontroller|inputmethod|keyboard/i;
/**
 * Dismisses system dialogs that are not the app's own (permission controller, keyboard). Denies; never grants.
 * Bounded: at most 6 rounds, each with a fresh dump. A dialog from `appPkg` itself is left alone.
 * Returns the dialogs it saw: { pkg, text, action }.
 */
export async function dismissSystemDialogs(L, driver, step, appPkg) {
  const seen = [];
  for (let i = 0; i < 6; i += 1) {
    const raw = await driver.getPageSource();
    const nodes = parseNodes(raw);
    const foreign = nodes.filter((n) => n.pkg !== "" && (n.pkg !== appPkg || SYSTEM_PKG.test(n.pkg)));
    const deny = foreign.find((n) => n.id.endsWith("permission_deny_button") || n.id.endsWith("permission_deny_and_dont_ask_again_button") || DENY.test(nameOf(n)));
    const hasAllow = foreign.some((n) => n.id.endsWith("permission_allow_button") || ALLOWISH.test(nameOf(n)));
    if (!deny && !hasAllow) break;
    await L.dump(driver, `${step}-sysdialog-${String(i)}`); // evidence, saved only when a dialog is present
    if (!deny) {
      seen.push({ pkg: foreign[0]?.pkg ?? "", text: "", action: "allow-only dialog left alone" });
      break;
    }
    const message = foreign.find((n) => n.id.endsWith("permission_message") || (nameOf(n).length > 25 && !n.clickable));
    const entry = { pkg: deny.pkg, text: nameOf(message ?? { text: "", desc: "" }).slice(0, 200), action: `tapped ${nameOf(deny)}` };
    seen.push(entry);
    L.note(`dismiss system dialog ${step}: ${entry.pkg} "${entry.text}" -> ${entry.action}`);
    tapNode(deny);
    await sleep(2000);
  }
  return seen;
}

// ---------- exact matchers, guarded actions (rescue run 2) ----------
/** A check failed because the probe script did something wrong or could not confirm the expected screen: label TEST BUG. */
export class TestBug extends Error {
  constructor(step, detail) {
    super(`TEST BUG at ${step}: ${detail}`);
    this.step = step;
    this.detail = detail;
  }
}
/** Exact resource-id equality. Ids are taken from real dumps (for example "change_server-server", "app.opentodo:id/connect"). */
export const idIs = (id) => (n) => n.id === id;
export const textIs = (t) => (n) => n.text === t || n.desc === t;
export const inPkg = (pkg) => (n) => n.pkg === pkg;
export const hasNode = (nodes, pkg, pred) => nodes.some((n) => n.pkg === pkg && pred(n));
export const isPasswordField = (n) => /EditText/.test(n.cls) && n.password;
export const hasSpinner = (nodes, pkg) => nodes.some((n) => n.pkg === pkg && /ProgressBar/.test(n.cls));

/**
 * Turns off the keyboard's contacts prompt up front, as far as adb allows, and records what worked.
 * The dialog guard still runs before every action, whatever this returns.
 */
export function disableImeContactsPrompt(L) {
  const ime = sh("settings get secure default_input_method").out.trim();
  const pkg = ime.includes("/") ? ime.split("/")[0] : null;
  const rec = { ime: ime.slice(0, 120), pkg, steps: [] };
  if (pkg) {
    const run = (label, cmd) => {
      const r = sh(cmd, 30000);
      rec.steps.push({ label, ok: r.ok, out: r.out.trim().slice(0, 200) });
    };
    run("pm revoke READ_CONTACTS", `pm revoke ${pkg} android.permission.READ_CONTACTS`);
    run("pm set-permission-flags user-fixed", `pm set-permission-flags ${pkg} android.permission.READ_CONTACTS user-fixed`);
    run("appops READ_CONTACTS ignore", `appops set ${pkg} READ_CONTACTS ignore`);
    rec.after = sh(`dumpsys package ${pkg} | grep -m4 READ_CONTACTS`, 30000).out.trim().slice(0, 400);
  }
  L.save("ime-contacts.json", JSON.stringify(rec, null, 2));
  L.note(`ime contacts prompt: ${rec.steps.map((x) => `${x.label}=${x.ok ? "ok" : "failed"}`).join(", ") || "no ime package found"}`);
  return rec;
}

/** Dialog guard, then dump. Use this instead of L.dump for any screen you will act on. */
export async function guardedDump(L, driver, step, appPkg) {
  const dialogs = await dismissSystemDialogs(L, driver, `${step}-g`, appPkg);
  return { xml: await L.dump(driver, step), dialogs };
}

/**
 * Finds a node with an exact matcher, taps it, then asserts the expected next screen with a bounded poll.
 * `expect(nodes)` must be true within expect.timeoutMs, otherwise this throws TestBug. Dialog guard before and after the tap.
 */
export async function guardedTap(L, driver, step, appPkg, find, expectFn, { timeoutMs = 20000, intervalMs = 2000, describe = "" } = {}) {
  const { xml } = await guardedDump(L, driver, `${step}-before`, appPkg);
  const node = parseNodes(xml).find((n) => n.pkg === appPkg && find(n));
  if (!node) throw new TestBug(step, `element to tap not found in ${appPkg} (${describe || "exact matcher"}); titles: ${names(xml, 6).join(" / ")}`);
  tapNode(node);
  L.note(`tap ${step}: id="${node.id}" text="${nameOf(node)}"`);
  const r = await pollUntil(async () => {
    await dismissSystemDialogs(L, driver, `${step}-after`, appPkg);
    const x = await driver.getPageSource();
    return expectFn(parseNodes(x)) ? x : null;
  }, { timeoutMs, intervalMs });
  if (!r.ok) {
    await L.dump(driver, `${step}-expectation-missed`);
    throw new TestBug(step, `expected next screen not seen within ${String(timeoutMs / 1000)} s`);
  }
  return { xml: r.value, ms: r.elapsedMs };
}

/**
 * Types into a field found by an exact matcher. Guard before the tap, after the keyboard appears, and after typing.
 * Up to 3 rounds (input text, key events, input text); verifies the field text (exact for plain, length for secrets).
 */
export async function guardedType(L, driver, step, appPkg, find, text, secret = false) {
  if (!/^[A-Za-z0-9@._:/-]+$/.test(text)) throw new TestBug(step, "text outside the supported set");
  const shown = secret ? `<${String(text.length)} chars hidden>` : text;
  const dialogs = [];
  for (let round = 0; round < 3; round += 1) {
    dialogs.push(...(await dismissSystemDialogs(L, driver, `${step}-r${String(round)}-a`, appPkg)));
    let node = parseNodes(await driver.getPageSource()).find((n) => n.pkg === appPkg && find(n));
    if (!node) {
      await L.dump(driver, `${step}-field-missing`);
      throw new TestBug(step, "field not found (exact matcher)");
    }
    tapNode(node);
    await sleep(1000);
    dialogs.push(...(await dismissSystemDialogs(L, driver, `${step}-r${String(round)}-b`, appPkg))); // the keyboard prompt appears when it opens
    node = parseNodes(await driver.getPageSource()).find((n) => n.pkg === appPkg && find(n)) ?? node;
    tapNode(node);
    await sleep(500);
    sh("input keycombination 113 29");
    sh("input keyevent 67");
    if (round === 1) typeKeys(text);
    else adbRaw(["shell", "input", "text", text]);
    await sleep(800);
    dialogs.push(...(await dismissSystemDialogs(L, driver, `${step}-r${String(round)}-c`, appPkg))); // and again after typing
    const xml = await L.dump(driver, `${step}-typed-r${String(round)}`);
    const after = parseNodes(xml).find((n) => n.pkg === appPkg && find(n));
    if (after && (secret ? after.text.length === text.length : after.text === text)) {
      L.note(`typed into ${step}: ${shown} (verified, round ${String(round)})`);
      return { verified: true, rounds: round + 1, dialogs };
    }
  }
  throw new TestBug(step, `typed text not verified after 3 rounds (${shown})`);
}

/** Reads container logs since a time, for harness containers only. Lines with credentials are dropped; access_token values are cut. Names and counts only in facts. */
export function harnessLogs(sinceIso, nameIncludes = "") {
  const list = spawnSync("docker", ["ps", "-a", "--filter", "name=qa-harness", "--format", "{{.Names}}"], { encoding: "utf8", timeout: 30000 });
  const names = (list.stdout ?? "").split("\n").map((x) => x.trim()).filter((x) => x && x.includes(nameIncludes));
  const out = {};
  for (const name of names) {
    const r = spawnSync("docker", ["logs", "--since", sinceIso, name], { encoding: "utf8", timeout: 60000, maxBuffer: 64 * 1024 * 1024 });
    const lines = `${r.stdout ?? ""}\n${r.stderr ?? ""}`.split("\n").filter((l) => l.trim() !== "");
    out[name] = scrub(lines.map((l) => l.replace(/access_token=[^&\s"]+/g, "access_token=[cut]")).join("\n")).split("\n").filter(Boolean).slice(-600);
  }
  return { names, logs: out };
}

/** WebView page URLs through two routes: Appium's mobile: getContexts, and the devtools socket via adb forward. Best effort, never throws. */
export async function webViewPages(driver, pkg) {
  const res = { appium: null, devtools: null };
  try {
    const ctx = await driver.execute("mobile: getContexts", { waitForWebviewMs: 3000 });
    res.appium = (Array.isArray(ctx) ? ctx : []).map((c) => ({ name: c.webviewName ?? c.id ?? null, pages: (c.webviewPages ?? []).map((pg) => ({ url: pg.url ?? null, title: pg.title ?? null })) }));
  } catch (e) {
    res.appium = { error: String(e?.message ?? e).slice(0, 160) };
  }
  try {
    const pid = sh(`pidof ${pkg}`).out.trim().split(/\s+/)[0];
    const sockets = sh("cat /proc/net/unix").out.split("\n").map((l) => /@(webview_devtools_remote_\d+)/.exec(l)?.[1]).filter((x) => x && (!pid || x.endsWith(`_${pid}`)));
    res.devtools = { pid: pid || null, sockets: [...new Set(sockets)], pages: [] };
    for (const sock of res.devtools.sockets.slice(0, 2)) {
      adbRaw(["forward", "tcp:9333", `localabstract:${sock}`]);
      try {
        const r = await fetch("http://127.0.0.1:9333/json", { signal: AbortSignal.timeout(5000) });
        const pages = await r.json();
        res.devtools.pages.push(...pages.map((pg) => ({ url: pg.url ?? null, title: pg.title ?? null, type: pg.type ?? null })));
      } catch (e) {
        res.devtools.error = String(e?.message ?? e).slice(0, 120);
      }
      adbRaw(["forward", "--remove", "tcp:9333"]);
    }
  } catch (e) {
    res.devtools = { error: String(e?.message ?? e).slice(0, 160) };
  }
  return res;
}
