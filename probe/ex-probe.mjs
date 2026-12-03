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
const PRIORITY = [/^skip$/i, /not now/i, /maybe later/i, /can.?t confirm/i, /don.?t verify|later/i, /^done$/i, /^continue$/i];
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
const loginFormNode = (n) => /(^|\/)(login-email_username|login-password)$/.test(n.id) || n.password;
const loginFormVisible = (xml) => parseNodes(xml).some((n) => n.pkg === PKG && loginFormNode(n));
const curl = (args) => {
  try {
    return execFileSync("curl", ["-sS", "-i", "--max-time", "20", ...args], { timeout: 30000 }).toString("utf8");
  } catch (e) {
    return `curl failed: ${String(e?.stderr ?? e?.message ?? e).slice(0, 200)}`;
  }
};
const flowsOf = (text) => /m\.login\.password/.test(text);

/** One recorded attempt: relaunch, enter the server, wait for the login form, then sign in. Never prints a credential. */
async function runAttempt(driver, name, address) {
  const dir = join(L.dir, name);
  const out = { name, address, focusAfterLaunch: null, dialogs: [], fieldKept: null, toastOrDialogAfterContinue: [], loginForm: false, focusAtEnd: null };
  const step = (suffix) => `${name}-${suffix}`;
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
  out.appFocusedAfterSeconds = focusPoll.ok ? Math.round(focusPoll.elapsedMs / 1000) : null;
  out.dialogs.push(...(await dismissSystemDialogs(L, driver, step("pre"), PKG)));

  let xml = await L.dump(driver, step("start"));
  const manual = parseNodes(xml).find((n) => /^sign in manually$/i.test(nameOf(n)));
  if (manual) {
    tapNode(manual);
    await sleep(3000);
  }
  const prov = await pollUntil(async () => hasText(await L.dump(driver, step("wait-provider")), /enter your account provider/i), { timeoutMs: 20000, intervalMs: 2000 });
  xml = await L.dump(driver, step("provider"));
  const server = parseNodes(xml).find(byId("change_server-server")) ?? parseNodes(xml).find(firstEdit());
  if (server) await typeInto(L, driver, step("server"), server, address);
  xml = await L.dump(driver, step("provider-typed"));
  out.fieldKept = parseNodes(xml).some((n) => /EditText/.test(n.cls) && n.text === address);
  const cont = parseNodes(xml).find(byId("login-continue"));
  out.providerScreenSeen = prov.ok;
  out.continueFound = Boolean(cont);
  if (cont) tapNode(cont);
  const formPoll = await pollUntil(async () => {
    const x = await L.dump(driver, step("after-continue"));
    return loginFormVisible(x) ? x : null;
  }, { timeoutMs: 45000, intervalMs: 3000 });
  out.loginForm = formPoll.ok;
  out.formAfterSeconds = formPoll.ok ? Math.round(formPoll.elapsedMs / 1000) : null;
  xml = formPoll.value ?? (await L.dump(driver, step("after-continue-last")));
  out.toastOrDialogAfterContinue = names(xml, 200).filter((t) => ERROR_TEXT.test(t)).slice(0, 5);
  out.dialogs.push(...(await dismissSystemDialogs(L, driver, step("post-continue"), PKG)));
  out.focusAtEnd = focusedApp(dir, step("focus-after-continue"));
  out.screenTitles = names(xml, 6);
  if (!formPoll.ok) await L.ev.capture(step("timeout-last"), xml);

  const lc = await grabLogcat(dir, step("after-continue"), PKG);
  out.logcat = lc;
  const tlsLines = scrub(readFileSync(join(dir, `logcat-${step("after-continue")}-app.txt`), "utf8"))
    .split("\n").filter((l) => TLS_ERR.test(l)).slice(0, 12).map((l) => l.slice(0, 300));
  out.tlsErrorLines = tlsLines;
  out.focusedPkg = out.focusAtEnd?.pkg ?? null;
  // SP-10 positive rule: Element X is the focused package AND a login-form element is visible after the server step.
  out.sp10 = out.focusedPkg === PKG && out.loginForm;
  if (!out.sp10) {
    out.lastLogcatLines = scrub(lastLines(join(dir, `logcat-${step("after-continue")}-app.txt`), 80).join("\n")).split("\n").map((l) => l.slice(0, 300));
    writeFileSync(join(dir, "last-80-app-log-lines.txt"), out.lastLogcatLines.join("\n") + "\n", "utf8");
  }
  writeFileSync(join(dir, "result.json"), JSON.stringify(out, null, 2), "utf8");
  return { out, xml };
}

/** Signs in on the login form, then walks the post-login prompts with bounded polls. Returns { reached, steps }. */
async function loginAndReachChats(driver, name, xmlWithForm) {
  const step = (suffix) => `${name}-${suffix}`;
  const user = parseNodes(xmlWithForm).find(byId("login-email_username"));
  if (user) {
    await typeInto(L, driver, step("user"), user, "qa-alice");
    const pass = parseNodes(await L.dump(driver, step("login-form"))).find(byId("login-password"));
    if (pass && alicePassword) await typeInto(L, driver, step("password"), pass, alicePassword, true);
    const go = parseNodes(await L.dump(driver, step("login-filled"))).find(byId("login-continue"));
    if (go) tapNode(go);
    await sleep(6000);
    let after = await L.dump(driver, step("after-login"));
    if (hasText(after, ERROR_TEXT)) {
      const u2 = parseNodes(after).find(byId("login-email_username"));
      if (u2) await typeInto(L, driver, step("user-retry"), u2, aliceId);
      const go2 = parseNodes(after).find(byId("login-continue"));
      if (go2) tapNode(go2);
      await sleep(6000);
      after = await L.dump(driver, step("after-retry"));
    }
  }
  const steps = [];
  let reached = false;
  let stuck = 0;
  for (let i = 1; i <= 12; i += 1) {
    await dismissSystemDialogs(L, driver, step(`sp11-${String(i)}`), PKG);
    const xml = await L.dump(driver, step(`sp11-step-${String(i)}`));
    const nodes = parseNodes(xml);
    if (nodes.some((n) => n.pkg === PKG && (nameOf(n) === "Chats" || /^no chats yet/i.test(nameOf(n))))) {
      reached = true;
      steps.push({ i, reachedChats: true });
      break;
    }
    let chosen = null;
    for (const re of PRIORITY) {
      chosen = nodes.find((n) => n.clickable && re.test(nameOf(n))) ?? null;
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
      const httpOut = curl([`${BASE}/.well-known/matrix/client`]);
      const httpsOut = CA_PATH && seed?.tls ? curl(["--cacert", CA_PATH, `https://127.0.0.1:${String(seed.tls.httpsPort)}/.well-known/matrix/client`]) : "no tls object in seed.json";
      const loginHttp = curl([`${BASE}/_matrix/client/v3/login`]);
      const loginHttps = CA_PATH && seed?.tls ? curl(["--cacert", CA_PATH, `https://127.0.0.1:${String(seed.tls.httpsPort)}/_matrix/client/v3/login`]) : "";
      L.save("wellknown-host.txt", `# http ${BASE}/.well-known/matrix/client\n${httpOut}\n\n# https (with the harness CA)\n${httpsOut}\n`);
      const status = (t) => (/^HTTP\/\S+ (\d+)/m.exec(t) ?? [])[1] ?? null;
      L.rec(
        "SP-16",
        "INFO",
        { httpStatus: status(httpOut), httpsStatus: status(httpsOut), httpBody: httpOut.split("\n\n").slice(1).join("\n\n").trim().slice(0, 300), httpsBody: httpsOut.split("\n\n").slice(1).join("\n\n").trim().slice(0, 300), passwordLoginHttp: flowsOf(loginHttp), passwordLoginHttps: flowsOf(loginHttps) },
        "see wellknown-host.txt",
      );
    });

    // SP-15: the user CA was written by probe/lib/install-ca.sh (run-lane.sh calls it before this script). ---------
    await guard(L, "SP-15", [], async () => {
      const f = join(L.dir, "sp15.json");
      const v = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : { status: "NOT_RUN", reason: "install-ca.sh left no sp15.json" };
      L.rec("SP-15", v.status, { hash: v.hash ?? null, reason: v.reason }, v.reason);
    });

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
        per[name] = { sp10: "SCRIPT_ERROR", sp11: "NOT_REACHED", note: String(e?.message ?? e).slice(0, 200) };
      }
    }
    L.save("attempts-summary.json", JSON.stringify(Object.fromEntries(Object.entries(per).map(([k, v]) => [k, { sp10: v.sp10, sp11: v.sp11, note: v.note ?? null, address: v.facts?.address ?? null, tlsErrorLines: v.facts?.tlsErrorLines ?? null, focusedPkg: v.facts?.focusedPkg ?? null, loginForm: v.facts?.loginForm ?? null }])), null, 2));
    // Aggregates when no attempt reached Chats.
    if (L.status("SP-10") === undefined) {
      const anyForm = Object.values(per).some((v) => v.sp10 === "PASS");
      const allNotRun = Object.values(per).every((v) => ["NOT_RUN", "NOT_REACHED"].includes(v.sp10));
      L.rec("SP-10", anyForm ? "PASS" : allNotRun ? "NOT_RUN" : "FAIL", { perAttempt: Object.fromEntries(Object.entries(per).map(([k, v]) => [k, v.sp10])) }, anyForm ? "login form reached, Chats not reached (see SP-11)" : "login form not reached in any attempt");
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
