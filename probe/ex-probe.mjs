// PROBE ONLY (never merged). Element X rescue lane: SP-12, SP-16, SP-15, SP-10, SP-11, SP-13a, SP-13b-direct, SP-14.
// Two recorded attempts (https first, then http). SP-10 and SP-1-style gates use positive pass rules.
// Passwords are typed into the app only; they are never written to facts, notes or files.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  Lane, guard, openSession, dryExit, readBadging, readSeedJson, parseNodes, nameOf, names, hasText, byId, firstEdit,
  typeInto, tapNode, sh, sleep, adbRaw, http, keysOf, ROOT, RUN_ID,
  pollUntil, focusedApp, grabLogcat, lastLines, logcatBeforeLaunch, dismissSystemDialogs, scrub,
  TestBug, idIs, hasNode, isPasswordField, hasSpinner, guardedDump, guardedTap, guardedType, disableImeContactsPrompt, harnessLogs,
} from "./lib.mjs";

dryExit("ex");

const L = new Lane("ex");
const readOr = (file) => (existsSync(file) ? readFileSync(file, "utf8") : "");
const badgingPath = join(L.dir, "badging.txt");
const badging = existsSync(badgingPath)
  ? readBadging(badgingPath)
  : { pkg: null, activity: null, versionName: null, permissions: [], nativeCode: null };
const PKG = badging.pkg;
const pins = JSON.parse(readFileSync(join(ROOT, "apps", "pins.json"), "utf8")).apps.elementx;
const PRIORITY = [/^skip$/i, /^not now$/i, /^maybe later$/i, /^can.?t confirm$/i, /^i.ll do it later$/i, /^done$/i, /^continue$/i];
const ERROR_TEXT = /error|invalid|incorrect|failed|unable|wrong/i;

let seed = null;
let secrets = null;
try {
  seed = readSeedJson("synapse");
  secrets = JSON.parse(
    readFileSync(join(ROOT, "node_modules", "qa-portfolio-harness", ".harness", "synapse", "secrets.json"), "utf8"),
  );
} catch (e) {
  L.note(`seed not read: ${String(e?.message ?? e).slice(0, 160)}`);
}
const BASE = seed?.baseUrl ?? "http://127.0.0.1:8008";
const PUBLIC = seed?.publicBaseUrl ?? "http://10.0.2.2:8008";
const aliceId = seed?.users?.alice?.userId ?? "@qa-alice:p3.test";
const alicePassword = secrets?.users?.alice?.password ?? null;
const adminAuth = seed?.users?.admin?.accessToken ? { authorization: `Bearer ${seed.users.admin.accessToken}` } : {};
const enc = encodeURIComponent;
const MARK = `p3probe${RUN_ID}`;
const ROOM_NAME = `p3-probe-${RUN_ID}`;

const PUBLIC_HTTPS = seed?.tls?.publicHttpsUrl ?? null;
const CA_PATH = seed?.tls?.caCertPath ?? null;
const TLS_ERR = /ssl|tls|certificate|cert path|handshake|x509|trust anchor|unable to find valid/i;
// Exact ids seen in the dumps of run 47188211827 (ex/ui/002-*, 004-*): onboarding-sign_in, change_server-server, login-continue.
const ID_SIGN_IN = "onboarding-sign_in";
const ID_SERVER = "change_server-server";
const ID_CONTINUE = "login-continue";
// The login screen was never captured before, so it is detected by structure: an EditText with the password attribute.
const loginScreen = (nodes) => hasNode(nodes, PKG, isPasswordField);
const curl = (args) => {
  try {
    return execFileSync("curl", ["-sS", "-i", "--max-time", "20", ...args], { timeout: 30000 }).toString("utf8");
  } catch (e) {
    return `curl failed: ${String(e?.stderr ?? e?.message ?? e).slice(0, 200)}`;
  }
};
const flowsOf = (text) => /m\.login\.password/.test(text);
const countLines = (logs, re) => Object.values(logs).reduce((n, ls) => n + ls.filter((l) => re.test(l)).length, 0);

/** One recorded attempt. Any step that cannot confirm its expected screen throws TestBug and the attempt is labelled TEST BUG. */
async function runAttempt(driver, name, address) {
  const dir = join(L.dir, name);
  const step = (suffix) => `${name}-${suffix}`;
  const out = { name, address, label: null, steps: [], dialogs: [], sinceIso: new Date().toISOString() };
  let xml = "";
  try {
    // Fresh state; logcat is cleared once, before the launch.
    sh(`am force-stop ${PKG}`);
    sh(`pm clear ${PKG}`);
    logcatBeforeLaunch();
    out.launch = sh(`am start -W -n ${PKG}/${badging.activity}`).out.trim().slice(0, 400);
    const focusPoll = await pollUntil(() => {
      const f = focusedApp(dir, step("focus-launch"));
      return f.pkg === PKG ? f : null;
    }, { timeoutMs: 60000, intervalMs: 3000 });
    out.focusAfterLaunch = focusPoll.value ?? focusedApp(dir, step("focus-launch-last"));
    if (!focusPoll.ok) throw new TestBug(step("launch"), "Element X did not take the focus within 60 s");
    // 1. Welcome -> provider screen (exact id onboarding-sign_in; next screen: change_server-server in the app).
    const t1 = await guardedTap(L, driver, step("sign-in"), PKG, idIs(ID_SIGN_IN), (nodes) => hasNode(nodes, PKG, idIs(ID_SERVER)), { timeoutMs: 20000 });
    out.steps.push({ step: "sign-in -> provider screen", ms: t1.ms });
    // 2. Type the address; exact text equality is verified.
    const ty = await guardedType(L, driver, step("server"), PKG, idIs(ID_SERVER), address);
    out.fieldKept = ty.verified;
    out.typeRounds = ty.rounds;
    out.dialogs.push(...ty.dialogs);
    // 3. Continue. Expected next screen: a spinner in the app, or the login screen.
    out.sinceIso = new Date(Date.now() - 2000).toISOString();
    const tapAt = Date.now();
    await guardedTap(L, driver, step("continue"), PKG, idIs(ID_CONTINUE), (nodes) => hasSpinner(nodes, PKG) || loginScreen(nodes), { timeoutMs: 15000, intervalMs: 1000 });
    // 4. Bounded poll for the login screen (45 s). The spinner timeline is recorded.
    const timeline = [];
    let spinnerFirst = null;
    let spinnerLast = null;
    const form = await pollUntil(async () => {
      await dismissSystemDialogs(L, driver, step("wait-login"), PKG);
      const x = await L.dump(driver, step("wait-login"));
      const nodes = parseNodes(x);
      const sp = hasSpinner(nodes, PKG);
      const t = Math.round((Date.now() - tapAt) / 1000);
      timeline.push({ t, spinner: sp, loginScreen: loginScreen(nodes), titles: names(x, 4) });
      if (sp) {
        spinnerFirst ??= t;
        spinnerLast = t;
      }
      xml = x;
      return loginScreen(nodes) ? x : null;
    }, { timeoutMs: 45000, intervalMs: 3000 });
    out.timeline = timeline;
    out.spinnerSeconds = spinnerFirst === null ? 0 : spinnerLast - spinnerFirst + 1;
    out.loginForm = form.ok;
    out.formAfterSeconds = form.ok ? Math.round(form.elapsedMs / 1000) : null;
    if (form.ok) {
      const ids = [...new Set(parseNodes(form.value).filter((n) => n.pkg === PKG && n.id).map((n) => n.id))];
      out.loginScreenIds = ids.slice(0, 30);
      out.loginScreenEditTexts = parseNodes(form.value).filter((n) => n.pkg === PKG && /EditText/.test(n.cls)).map((n) => ({ id: n.id, password: n.password }));
    }
    xml = form.value ?? xml;
    out.screenTitles = names(xml, 6);
    out.errorTexts = names(xml, 200).filter((t) => ERROR_TEXT.test(t)).slice(0, 5);
  } catch (e) {
    if (e instanceof TestBug) {
      out.label = "TEST BUG";
      out.testBug = { step: e.step, detail: e.detail };
      L.note(`${name}: ${e.message}`);
    } else throw e;
  }
  // Evidence, always: focus, logcat, connectivity, and what the servers saw since just before Continue.
  out.focusAtEnd = focusedApp(dir, step("focus-end"));
  out.focusedPkg = out.focusAtEnd?.pkg ?? null;
  writeFileSync(join(dir, "dumpsys-connectivity.txt"), sh("dumpsys connectivity", 60000).out, "utf8");
  const lc = await grabLogcat(dir, step("end"), PKG);
  out.logcat = lc;
  out.tlsErrorLines = scrub(readFileSync(join(dir, `logcat-${step("end")}-app.txt`), "utf8")).split("\n").filter((l) => TLS_ERR.test(l)).slice(0, 12).map((l) => l.slice(0, 300));
  const srv = harnessLogs(out.sinceIso);
  out.serverContainers = srv.names;
  writeFileSync(join(dir, "server-logs.txt"), Object.entries(srv.logs).map(([n, ls]) => `# ${n}\n${ls.join("\n")}`).join("\n\n") + "\n", "utf8");
  out.serverWellKnownLines = countLines(srv.logs, /well-known\/matrix\/client/);
  out.serverMatrixLines = countLines(srv.logs, /\/_matrix\//);
  // U2/U3 reading. Only an access line that came after Continue counts as "the request reached the server".
  out.reachedServer = out.serverWellKnownLines > 0 || out.serverMatrixLines > 0;
  if (/^https:/.test(address)) out.u3 = out.reachedServer ? "request reached the TLS front after Continue: Element X completed the TLS handshake (trusted the user CA)" : out.tlsErrorLines.length ? "TLS or certificate lines in the app log; see tlsErrorLines" : "no request reached the servers; trust of the user CA unknown";
  // SP-10 positive rule: Element X is the focused package AND the login screen is visible after the server step.
  out.sp10 = out.focusedPkg === PKG && out.loginForm === true;
  if (!out.sp10) {
    const last = scrub(lastLines(join(dir, `logcat-${step("end")}-app.txt`), 80).join("\n")).split("\n").map((l) => l.slice(0, 300));
    writeFileSync(join(dir, "last-80-app-log-lines.txt"), last.join("\n") + "\n", "utf8");
    await L.ev.capture(step("final"), xml || "<hierarchy/>");
  }
  writeFileSync(join(dir, "result.json"), JSON.stringify(out, null, 2), "utf8");
  return { out, xml };
}

/** Signs in on the login screen, then walks the post-login prompts with bounded polls. Prompt texts are closed exact lists. */
async function loginAndReachChats(driver, name, xmlWithForm) {
  const step = (suffix) => `${name}-${suffix}`;
  const nodes0 = parseNodes(xmlWithForm).filter((n) => n.pkg === PKG && /EditText/.test(n.cls));
  const userField = nodes0.find((n) => !n.password);
  const passField = nodes0.find((n) => n.password);
  if (!userField || !passField) throw new TestBug(step("login"), "login screen has no plain and password EditText pair");
  const sameField = (ref) => (n) => /EditText/.test(n.cls) && n.password === ref.password && (ref.id !== "" ? n.id === ref.id : n.boundsRaw === ref.boundsRaw);
  await guardedType(L, driver, step("user"), PKG, sameField(userField), "qa-alice");
  // The keyboard hides the password field on this small screen: hide it (never Back), then assert the field is visible.
  const hide = { method: "hideKeyboard", error: null };
  try {
    await driver.hideKeyboard();
  } catch (e) {
    hide.error = String(e?.message ?? e).slice(0, 160);
    hide.method = "UiScrollable";
    try {
      await driver.$('android=new UiScrollable(new UiSelector().scrollable(true)).scrollIntoView(new UiSelector().resourceId("login-password"))');
    } catch (e2) {
      hide.scrollError = String(e2?.message ?? e2).slice(0, 160);
    }
  }
  await sleep(1000);
  const pwVisible = await pollUntil(async () => {
    await dismissSystemDialogs(L, driver, step("after-hide"), PKG);
    return hasNode(parseNodes(await driver.getPageSource()), PKG, idIs("login-password"));
  }, { timeoutMs: 10000, intervalMs: 2000 });
  hide.passwordVisible = pwVisible.ok;
  L.save(`${step("keyboard-hide")}.json`, JSON.stringify(hide, null, 2));
  L.note(`${step("keyboard-hide")}: ${hide.method}, login-password visible: ${String(pwVisible.ok)}`);
  if (!pwVisible.ok) {
    await L.dump(driver, step("password-not-visible"));
    throw new TestBug(step("password"), "password field not visible after keyboard hide");
  }
  if (!alicePassword) throw new TestBug(step("password"), "seeded password not readable");
  await guardedType(L, driver, step("password"), PKG, sameField(passField), alicePassword, true);
  // Submit with the keyboard action; the screen must leave the login form.
  sh("input keyevent 66");
  let gone = await pollUntil(async () => {
    await dismissSystemDialogs(L, driver, step("after-enter"), PKG);
    return !loginScreen(parseNodes(await driver.getPageSource()));
  }, { timeoutMs: 15000, intervalMs: 3000 });
  if (!gone.ok) {
    // Fall back to the exact Continue id, which is on the provider screen (login-continue); only if it is present here.
    await guardedTap(L, driver, step("login-continue"), PKG, idIs(ID_CONTINUE), (nodes) => !loginScreen(nodes), { timeoutMs: 30000 });
  }
  const steps = [];
  let reached = false;
  let stuck = 0;
  for (let i = 1; i <= 12; i += 1) {
    const { xml } = await guardedDump(L, driver, step(`sp11-step-${String(i)}`), PKG);
    const nodes = parseNodes(xml);
    if (nodes.some((n) => n.pkg === PKG && n.text === "Chats")) {
      reached = true;
      steps.push({ i, reachedChats: true });
      break;
    }
    let chosen = null;
    for (const re of PRIORITY) {
      chosen = nodes.find((n) => n.pkg === PKG && n.clickable && re.test(nameOf(n))) ?? null;
      if (chosen) break;
    }
    steps.push({ i, titles: names(xml, 6), tapped: chosen ? nameOf(chosen) : null });
    if (chosen) {
      stuck = 0;
      tapNode(chosen);
      await sleep(3000);
    } else {
      stuck += 1;
      if (stuck >= 3) break;
      await sleep(3000);
    }
  }
  return { reached, steps };
}

/** SP-13a, SP-13b-direct and SP-14: only after SP-11 passed, once, in the attempt that reached Chats. */
async function runLaterChecks(driver, S) {
    // SP-13a -------------------------------------------------------------------------------------
    await guard(L, "SP-13a", ["SP-11"], async () => {
      const devUrl = `${BASE}/_synapse/admin/v2/users/${enc(aliceId)}/devices`;
      const d = await http("GET", devUrl, { headers: adminAuth });
      const devices = Array.isArray(d.json?.devices) ? d.json.devices : [];
      const total = d.json?.total ?? null;
      if (total !== 1 || devices.length !== 1) {
        L.rec("SP-13a", "FAIL", { listStatus: d.status, total, responseKeys: keysOf(d.json) }, "alice does not have exactly one device");
        return;
      }
      const del = await http("DELETE", `${devUrl}/${enc(devices[0].device_id)}`, { headers: adminAuth });
      const started = Date.now();
      let seen = null;
      while (Date.now() - started < 90000 && !seen) {
        await sleep(10000);
        const xml = await L.dump(driver, "sp13a-poll");
        const hit = parseNodes(xml).find((n) => /signed out|session expired|logged out|Be in your element|Sign in manually/i.test(nameOf(n)));
        if (hit) seen = nameOf(hit);
        else {
          const set = parseNodes(xml).find(byId("home_screen-settings"));
          if (set) {
            tapNode(set);
            await sleep(2000);
            sh("input keyevent 4");
            await sleep(1500);
          }
        }
      }
      S.loggedOut = Boolean(seen);
      L.rec(
        "SP-13a",
        seen ? "PASS" : "FAIL",
        { total, deleteStatus: del.status, noticedAfterSeconds: seen ? Math.round((Date.now() - started) / 1000) : null, noticedText: seen ? "sign-out text seen" : null },
        seen ? `noticed the removed device: ${seen}` : "sign-out not noticed within 90 s",
      );
    });

    // SP-13b-direct ------------------------------------------------------------------------------
    await guard(L, "SP-13b-direct", ["SP-11"], async () => {
      const created = await http("POST", `${BASE}/_matrix/client/v3/createRoom`, { headers: adminAuth, body: { preset: "private_chat", name: ROOM_NAME } });
      const roomId = created.json?.room_id;
      if (!roomId) {
        L.rec("SP-13b-direct", "FAIL", { createStatus: created.status }, "admin could not create the room");
        return;
      }
      const joined = await http("POST", `${BASE}/_synapse/admin/v1/join/${enc(roomId)}`, { headers: adminAuth, body: { user_id: aliceId } });
      if (S.loggedOut) {
        const rl = await runAttempt(driver, "relogin", S.address);
        if (rl.out.loginForm) await loginAndReachChats(driver, "relogin", rl.xml);
      }
      let row = null;
      for (let i = 0; i < 3 && !row; i += 1) {
        const xml = await L.dump(driver, `sp13b-chats-${String(i)}`);
        row = parseNodes(xml).find((n) => nameOf(n).includes(ROOM_NAME)) ?? null;
        if (!row) await sleep(3000);
      }
      if (!row) {
        L.rec("SP-13b-direct", "FAIL", { createStatus: created.status, joinStatus: joined.status, roomShown: false }, "room did not appear under Chats");
        return;
      }
      tapNode(row);
      await sleep(3000);
      const editor = parseNodes(await L.dump(driver, "sp13b-room")).find(byId("text_editor"));
      if (editor) await typeInto(L, driver, "room-message", editor, MARK);
      const send = parseNodes(await L.dump(driver, "sp13b-typed")).find((n) => n.clickable && /send/i.test(n.desc));
      if (send) tapNode(send);
      else L.note("no send button matched");
      const started = Date.now();
      let found = false;
      while (Date.now() - started < 30000 && !found) {
        await sleep(5000);
        const m = await http("GET", `${BASE}/_synapse/admin/v1/rooms/${enc(roomId)}/messages?dir=b&limit=50`, { headers: adminAuth });
        found = JSON.stringify(m.json ?? {}).includes(MARK);
      }
      L.rec(
        "SP-13b-direct",
        found ? "PASS" : "FAIL",
        { createStatus: created.status, joinStatus: joined.status, roomShown: true, sendButtonFound: Boolean(send), markerSeenWithinSeconds: found ? Math.round((Date.now() - started) / 1000) : null },
        found ? "" : "marker not seen in the room within 30 s",
      );
    });

    // SP-14 --------------------------------------------------------------------------------------
    await guard(L, "SP-14", ["SP-11"], async () => {
      await dismissSystemDialogs(L, driver, "sp14-pre", PKG);
      const links = ["https://matrix.to/#/@qa-bob:p3.test", "https://app.element.io/#/room/%23x:p3.test", "matrix:u/qa-bob:p3.test"];
      const appLinks = sh(`pm get-app-links ${PKG}`).out.trim().slice(0, 400);
      const linkFacts = [];
      for (let i = 0; i < links.length; i += 1) {
        sh(`am start -a android.intent.action.VIEW -d '${links[i]}' -p ${PKG}`);
        await sleep(4000);
        const resumed = sh("dumpsys activity activities | grep -m1 mResumedActivity").out;
        await L.dump(driver, `sp14-link-${String(i + 1)}`);
        linkFacts.push({ link: i + 1, opensInApp: resumed.includes(PKG) });
      }
      const triplet = async () => {
        const hashes = [];
        for (let k = 0; k < 3; k += 1) {
          const png = adbRaw(["exec-out", "screencap", "-p"], 60000).out;
          hashes.push({ sha256: createHash("sha256").update(png).digest("hex"), bytes: png.length });
          await sleep(2000);
        }
        return hashes;
      };
      let shots = await triplet();
      let equal = shots.every((h) => h.sha256 === shots[0].sha256);
      if (!equal) {
        const more = await triplet();
        equal = more.every((h) => h.sha256 === more[0].sha256);
        shots = [...shots, ...more];
      }
      L.rec(
        "SP-14",
        equal && linkFacts.every((f) => f.opensInApp) ? "PASS" : "PARTIAL",
        { appLinks, linkFacts, screenshotRepeatStable: equal, screenshots: shots.map((s) => ({ bytes: s.bytes, sha256: s.sha256 })), maestroOverlap: "NOT_RUN in CI: done by reading .maestro/tests at the tag" },
        !linkFacts.every((f) => f.opensInApp) ? "no link resolved to the app (opensInApp false); the screenshots show the same screen, not a link open" : equal ? "" : "screenshots of the home screen did not repeat",
      );
    });
}

async function main() {
  const app = { appPackage: PKG, appActivity: badging.activity };
  let driver = null;
  try {
    // The probe controls the launch: no auto-launch at session start (the attempts launch with am start -W).
    driver = await openSession(app, { "appium:autoLaunch": false });
    L.note("driver session opened (autoLaunch false)");
  } catch (e) {
    L.note(`driver session failed: ${String(e?.message ?? e).slice(0, 200)}`);
  }
  const S = {};
  try {
    // SP-12 --------------------------------------------------------------------------------------
    await guard(L, "SP-12", [], async () => {
      const apk = join(ROOT, ".cache", "apks", pins.assetName);
      const present = existsSync(apk);
      const bytes = present ? readFileSync(apk) : Buffer.alloc(0);
      const size = bytes.length;
      const sha = createHash("sha256").update(bytes).digest("hex");
      const install = /Success/.test(readOr(join(L.dir, "install.txt")));
      const pass = present && size === pins.size && sha === pins.sha256 && install;
      L.rec(
        "SP-12",
        pass ? "PASS" : "FAIL",
        { present, size, pinSize: pins.size, sha256Matches: sha === pins.sha256, installOk: install, package: PKG, signerLine: readOr(join(L.dir, "apksigner.txt")).split("\n").find((l) => /SHA-256 digest/.test(l)) ?? null },
        pass ? "" : "APK does not match the pin or did not install",
      );
    });

    // SP-16: host-side well-known facts (answers U1 with run evidence). No secret in these bodies. ----------------
    await guard(L, "SP-16", [], async () => {
      const controlSince = new Date(Date.now() - 1000).toISOString();
      const httpOut = curl([`${BASE}/.well-known/matrix/client`]);
      const httpsOut = CA_PATH && seed?.tls ? curl(["--cacert", CA_PATH, `https://127.0.0.1:${String(seed.tls.httpsPort)}/.well-known/matrix/client`]) : "no tls object in seed.json";
      const loginHttp = curl([`${BASE}/_matrix/client/v3/login`]);
      const loginHttps = CA_PATH && seed?.tls ? curl(["--cacert", CA_PATH, `https://127.0.0.1:${String(seed.tls.httpsPort)}/_matrix/client/v3/login`]) : "";
      // Control: the curl requests above must show up in the harness logs, otherwise the logs cannot prove anything about the app.
      const ctl = harnessLogs(controlSince);
      L.save("harness-containers.txt", ctl.names.join("\n") + "\n");
      L.save("control-logs.txt", Object.entries(ctl.logs).map(([n, ls]) => `# ${n}\n${ls.join("\n")}`).join("\n\n") + "\n");
      S.control = { containers: ctl.names, wellKnownLines: countLines(ctl.logs, /well-known\/matrix\/client/), matrixLines: countLines(ctl.logs, /\/_matrix\//) };
      L.save("wellknown-host.txt", `# http ${BASE}/.well-known/matrix/client\n${httpOut}\n\n# https (with the harness CA)\n${httpsOut}\n`);
      const status = (t) => (/^HTTP\/\S+ (\d+)/m.exec(t) ?? [])[1] ?? null;
      L.rec(
        "SP-16",
        "INFO",
        { httpStatus: status(httpOut), httpsStatus: status(httpsOut), httpBody: httpOut.split("\n\n").slice(1).join("\n\n").trim().slice(0, 300), httpsBody: httpsOut.split("\n\n").slice(1).join("\n\n").trim().slice(0, 300), passwordLoginHttp: flowsOf(loginHttp), passwordLoginHttps: flowsOf(loginHttps) },
        "see wellknown-host.txt",
      );
      L.note(`control: ${JSON.stringify(S.control)}`);
    });

    // SP-15: the user CA was written by probe/lib/install-ca.sh (run-lane.sh calls it before this script). ---------
    await guard(L, "SP-15", [], async () => {
      const f = join(L.dir, "sp15.json");
      const v = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : { status: "NOT_RUN", reason: "install-ca.sh left no sp15.json" };
      L.rec("SP-15", v.status, { hash: v.hash ?? null, reason: v.reason }, v.reason);
    });

    if (driver) disableImeContactsPrompt(L);

    // Attempts: https first, then http. Both are recorded. ---------------------------------------------------------
    const attempts = [
      ["attempt-https", PUBLIC_HTTPS],
      ["attempt-http", PUBLIC],
    ];
    const per = {};
    for (const [name, address] of attempts) {
      if (!address) {
        per[name] = { sp10: "NOT_RUN", sp11: "NOT_REACHED", note: "no address (no tls object in seed.json)" };
        continue;
      }
      if (name === "attempt-https" && L.status("SP-15") !== "PASS") {
        per[name] = { sp10: "NOT_RUN", sp11: "NOT_REACHED", note: `CA not installed (SP-15 ${String(L.status("SP-15"))})` };
        continue;
      }
      if (!driver || L.status("SP-12") !== "PASS") {
        per[name] = { sp10: "NOT_REACHED", sp11: "NOT_REACHED", note: "no driver or SP-12 not PASS" };
        continue;
      }
      try {
        const r = await runAttempt(driver, name, address);
        per[name] = { sp10: r.out.sp10 ? "PASS" : "FAIL", sp11: "NOT_REACHED", facts: r.out };
        if (r.out.sp10) {
          const c = await loginAndReachChats(driver, name, r.xml);
          per[name].sp11 = c.reached ? "PASS" : c.steps.some((x) => x.tapped === null) ? "PARTIAL" : "FAIL";
          per[name].steps = c.steps;
          if (c.reached && !S.chatsAttempt) {
            S.chatsAttempt = name;
            S.address = address;
            L.rec("SP-10", "PASS", { attempt: name, address, focusedPackage: PKG, loginFormVisibleAfterServerStep: true }, `positive rule met via ${name}`);
            L.rec("SP-11", "PASS", { attempt: name, steps: c.steps }, `Chats reached via ${name}`);
            await runLaterChecks(driver, S);
          }
        }
      } catch (e) {
        per[name] = per[name] ?? { sp10: "SCRIPT_ERROR", sp11: "NOT_REACHED" };
        if (e instanceof TestBug) {
          per[name].sp11 = "FAIL";
          per[name].note = `TEST BUG: ${e.message}`.slice(0, 240);
        } else per[name].note = String(e?.message ?? e).slice(0, 200);
      }
    }
    L.save("attempts-summary.json", JSON.stringify(Object.fromEntries(Object.entries(per).map(([k, v]) => [k, { sp10: v.sp10, sp11: v.sp11, note: v.note ?? null, address: v.facts?.address ?? null, label: v.facts?.label ?? null, testBug: v.facts?.testBug ?? null, fieldKept: v.facts?.fieldKept ?? null, spinnerSeconds: v.facts?.spinnerSeconds ?? null, reachedServer: v.facts?.reachedServer ?? null, u3: v.facts?.u3 ?? null, tlsErrorLines: v.facts?.tlsErrorLines ?? null, focusedPkg: v.facts?.focusedPkg ?? null, loginForm: v.facts?.loginForm ?? null }])), null, 2));
    // Aggregates when no attempt reached Chats.
    if (L.status("SP-10") === undefined) {
      const anyForm = Object.values(per).some((v) => v.sp10 === "PASS");
      const allNotRun = Object.values(per).every((v) => ["NOT_RUN", "NOT_REACHED"].includes(v.sp10));
      L.rec("SP-10", anyForm ? "PASS" : allNotRun ? "NOT_RUN" : "FAIL", { perAttempt: Object.fromEntries(Object.entries(per).map(([k, v]) => [k, { sp10: v.sp10, label: v.facts?.label ?? null, spinnerSeconds: v.facts?.spinnerSeconds ?? null, reachedServer: v.facts?.reachedServer ?? null, u3: v.facts?.u3 ?? null }])) }, anyForm ? "login form reached, Chats not reached (see SP-11)" : "login form not reached in any attempt");
    }
    if (L.status("SP-11") === undefined) {
      const part = Object.values(per).some((v) => v.sp11 === "PARTIAL");
      L.rec("SP-11", L.status("SP-10") === "PASS" ? (part ? "PARTIAL" : "FAIL") : "NOT_REACHED", { perAttempt: Object.fromEntries(Object.entries(per).map(([k, v]) => [k, { sp11: v.sp11, steps: v.steps ?? null }])) }, "Chats not reached");
    }
    for (const id of ["SP-13a", "SP-13b-direct", "SP-14"]) if (L.status(id) === undefined) L.rec(id, "NOT_REACHED", { blocker: "SP-11" }, "SP-11 not reached; not retried");
  } finally {
    try {
      await driver?.deleteSession();
    } catch {
      /* ignore */
    }
  }
}

main()
  .catch((e) => L.note(`probe main error: ${String(e?.message ?? e).slice(0, 200)}`))
  .finally(() => process.exit(0));
