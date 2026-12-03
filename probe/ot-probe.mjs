// PROBE ONLY (never merged). OpenTodo lane: SP-1, SP-3, SP-2, SP-4 (plan v2, section 2.B3).
// Status comes from the rules in each check; no value of a credential is written to any artifact.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  Lane, guard, openSession, dryExit, readBadging, readSeedJson, parseNodes, nameOf, interactiveStats,
  typeInto, tapNode, sh, sleep, ROOT, keysOf, http,
  pollUntil, focusedApp, grabLogcat, lastLines, logcatBeforeLaunch, dismissSystemDialogs, scrub,
} from "./lib.mjs";

dryExit("ot");

const PINNED_SIGNER = "ff2eacdf7e79712e44fdd9d2e3110891e712c170ea516bd3fbbecc291072befa";
const EMU_ADDR = "http://10.0.2.2:8082";
const WARN = /http|insecure|not secure|warning|unencrypted/i;
const ACCEPT = /continue|proceed|anyway|use|ok|yes/i;
const CONNECT = /connect|continue|next|open|save|start/i;
const SIGNIN = /sign in|log in|login/i;

const L = new Lane("ot");
const readOr = (file) => (existsSync(file) ? readFileSync(file, "utf8") : "");
const signerDigest = (text) => {
  // apksigner prints "V2 Signer: certificate SHA-256 digest: <hex>" (no "#1"), so match the first digest line.
  const m = /certificate SHA-256 digest:\s*([0-9a-f]{64})/i.exec(text);
  return m ? m[1].toLowerCase() : null;
};
const hasEditOrPassword = (xml) => parseNodes(xml).some((n) => /EditText/.test(n.cls) || n.password);

const badgingPath = join(L.dir, "badging.txt");
const badging = existsSync(badgingPath)
  ? readBadging(badgingPath)
  : { pkg: null, activity: null, versionName: null, permissions: [], nativeCode: null };
const PKG = badging.pkg;

let seed = null;
let ownerPassword = null;
try {
  seed = readSeedJson("opentodo");
  const secrets = JSON.parse(
    readFileSync(join(ROOT, "node_modules", "qa-portfolio-harness", ".harness", "opentodo", "secrets.json"), "utf8"),
  );
  ownerPassword = secrets?.users?.owner?.password ?? null;
} catch (e) {
  L.note(`seed not read: ${String(e?.message ?? e).slice(0, 160)}`);
}
const BASE = seed?.baseUrl ?? "http://127.0.0.1:8082";
const owner = seed?.users?.owner ?? {};
const bearer = owner.apiToken ?? null;
const auth = bearer ? { authorization: `Bearer ${bearer}` } : {};

/** Documented signing digest, re-read at the tag. If the docs name exactly one digest near a signing word, the docs win. */
async function documentedDigest() {
  try {
    const r = await fetch("https://raw.githubusercontent.com/OpenTodoApp/OpenTodo/v1.11.0/docs/android-app.md", {
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) return { status: r.status, digests: [] };
    const text = await r.text();
    const lines = text.split("\n").filter((l) => /sha-?256|fingerprint|certificate|signing/i.test(l));
    const digests = [...new Set([...lines.join("\n").matchAll(/\b[0-9a-f]{64}\b/gi)].map((m) => m[0].toLowerCase()))];
    return { status: r.status, digests };
  } catch (e) {
    return { status: null, digests: [], error: String(e?.message ?? e).slice(0, 120) };
  }
}

async function appsCount() {
  const r = await http("GET", `${BASE}/api/v1/me/apps`, { headers: auth });
  const j = r.json;
  const count = Array.isArray(j) ? j.length : Array.isArray(j?.apps) ? j.apps.length : null;
  return { status: r.status, count, shape: Array.isArray(j) ? "array" : keysOf(j).slice(0, 12) };
}

async function loadOpenApi() {
  try {
    const r = await fetch(`${BASE}/api/v1/openapi.json`, { signal: AbortSignal.timeout(20000) });
    const text = await r.text();
    L.save("openapi.json", text);
    return JSON.parse(text);
  } catch (e) {
    L.note(`openapi not read: ${String(e?.message ?? e).slice(0, 120)}`);
    return null;
  }
}

function loginFieldNames(openapi) {
  const schema = openapi?.paths?.["/api/v1/auth/login"]?.post?.requestBody?.content?.["application/json"]?.schema;
  return schema?.properties ? Object.keys(schema.properties) : null;
}

async function main() {
  const app = { appPackage: PKG, appActivity: badging.activity };
  let driver = null;
  try {
    // No auto-launch: the first launch of the app is the one SP-1 controls (U5: a session start may have launched it before).
    driver = await openSession(app, { "appium:autoLaunch": false });
    L.note("driver session opened (autoLaunch false)");
  } catch (e) {
    L.note(`driver session failed: ${String(e?.message ?? e).slice(0, 200)}`);
  }

  const S = {};
  try {
    const openapi = await loadOpenApi();
    const declared = loginFieldNames(openapi);
    const loginBody = declared
      ? Object.fromEntries(
          declared
            .filter((k) => /^(email|password)$/i.test(k))
            .map((k) => [k, /password/i.test(k) ? ownerPassword : owner.email]),
        )
      : { email: owner.email, password: ownerPassword };
    S.appsBefore = await appsCount();
    L.note(`apps before sign-in: status ${String(S.appsBefore.status)} count ${String(S.appsBefore.count)}`);

    // SP-1 -------------------------------------------------------------------------------------------
    await guard(L, "SP-1", [], async () => {
      const apksig = readOr(join(L.dir, "apksigner.txt"));
      const digest = signerDigest(apksig);
      const doc = await documentedDigest();
      const expected = doc.digests.length === 1 ? doc.digests[0] : PINNED_SIGNER;
      const certMatches = digest !== null && digest === expected;
      const installOk = /Success/.test(readOr(join(L.dir, "install.txt")));
      // Fresh start: stop, clear logcat once, launch once with am start -W (the launcher activity from aapt2 badging).
      sh(`am force-stop ${PKG}`);
      logcatBeforeLaunch();
      let startOut = sh(`am start -W -n ${PKG}/${badging.activity}`).out.trim();
      let launcher = "am start -W";
      if (!/Status:\s*ok/i.test(startOut)) {
        const mk = sh(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`).out.trim();
        startOut = `${startOut}\n--- monkey fallback ---\n${mk}`;
        launcher = "am start -W, then monkey";
      }
      L.save("sp1-launch-output.txt", startOut.slice(0, 2000) + "\n");
      // Bounded readiness poll: 90 s, every 3 s. Each round records focus, pid and whether the page source has content.
      const rounds = [];
      let dialogs = [];
      const ready = await pollUntil(async () => {
        dialogs = dialogs.concat(await dismissSystemDialogs(L, driver, `sp1-r${String(rounds.length)}`, PKG));
        const f = focusedApp(L.dir, `sp1-poll-${String(rounds.length)}`);
        const pid = sh(`pidof ${PKG}`).out.trim();
        const x = await L.dump(driver, `sp1-poll-${String(rounds.length)}`);
        const nodes = parseNodes(x);
        const webView = nodes.some((n) => /android\.webkit\.WebView/.test(n.cls));
        const content = nodes.some((n) => n.pkg === PKG && nameOf(n) !== "");
        rounds.push({ round: rounds.length, focusedPkg: f.pkg, focusedActivity: f.activity, pid: pid || null, webView, content });
        return f.pkg === PKG && (webView || content) ? { f, x } : null;
      }, { timeoutMs: 90000, intervalMs: 3000 });
      const finalFocus = focusedApp(L.dir, "sp1-final");
      const xml = ready.value?.x ?? (await L.dump(driver, "sp1-final"));
      const nodePresent = parseNodes(xml).some((n) => n.pkg === PKG);
      const anr = /isn't responding|has stopped|keeps stopping/i.test(xml);
      const lc = await grabLogcat(L.dir, "after-launch", PKG);
      for (const [file, cmd] of [["dumpsys-package-head.txt", `dumpsys package ${PKG} | head -80`], ["pm-abi.txt", `pm dump ${PKG} | grep -m1 primaryCpuAbi`]]) L.save(file, sh(cmd, 60000).out);
      const appLog = join(L.dir, "logcat-after-launch-app.txt");
      const deathLines = scrub(readFileSync(appLog, "utf8")).split("\n").filter((l) => /FATAL EXCEPTION|ANR in|Process .* died|has died/i.test(l)).slice(0, 10).map((l) => l.slice(0, 300));
      const processPresent = sh(`pidof ${PKG}`).out.trim() !== "";
      const abi = readOr(join(L.dir, "pm-abi.txt")).trim();
      // SP-1 positive rule: PASS only when the app is the FOCUSED app after the bounded poll (plus install and signer, which passed before).
      const focused = finalFocus.pkg === PKG;
      const pass = installOk && certMatches && focused;
      const lastApp = pass ? [] : scrub(lastLines(appLog, 100).join("\n")).split("\n").map((l) => l.slice(0, 300));
      if (!pass) writeFileSync(join(L.dir, "last-100-app-log-lines.txt"), lastApp.join("\n") + "\n", "utf8");
      // U5: name the cause, or say it is still unknown.
      const alreadyRunning = /already running|delivered to currently running|top-most instance/i.test(startOut);
      const notifDialog = dialogs.some((d) => /permissioncontroller/i.test(d.pkg));
      let cause = "still unknown";
      if (pass) cause = alreadyRunning ? "launch reported an already-running instance, but the app reached focus" : "none: app focused after the bounded poll";
      else if (deathLines.length > 0) cause = "process crash or death (see deathLines)";
      else if (!processPresent) cause = "process absent after launch (see launch output and app log)";
      else if (notifDialog && finalFocus.pkg && /permissioncontroller/i.test(finalFocus.pkg)) cause = "U5 hypothesis: a permission dialog kept the focus";
      else if (finalFocus.pkg && finalFocus.pkg !== PKG) cause = `another package held the focus: ${finalFocus.pkg}`;
      L.rec(
        "SP-1",
        pass ? "PASS" : "FAIL",
        {
          package: PKG,
          launcher,
          launchOutput: startOut.slice(0, 400),
          alreadyRunningText: alreadyRunning,
          focusedPackage: finalFocus.pkg,
          focusedActivity: finalFocus.activity,
          mCurrentFocus: finalFocus.mCurrentFocus,
          resumed: finalFocus.resumed,
          readyWithinSeconds: ready.ok ? Math.round(ready.elapsedMs / 1000) : null,
          pollRounds: rounds,
          dialogsSeen: dialogs,
          processPresent,
          deathLines,
          logcat: lc,
          versionName: badging.versionName,
          installOk,
          nodePresent,
          anr,
          certMatches,
          signerDigest: digest,
          expectedDigest: expected,
          docDigestCount: doc.digests.length,
          docStatus: doc.status,
          primaryCpuAbi: abi.slice(0, 60),
          permissions: badging.permissions.length,
          cause,
        },
        pass ? "" : "certificate, install or launch check failed; see facts",
      );
    });

    // SP-3 -------------------------------------------------------------------------------------------
    await guard(L, "SP-3", ["SP-1"], async () => {
      if (!driver) throw new Error("no driver session");
      const dumps = [];
      const shot = (label) => {
        dumps.push(label);
        return L.dump(driver, label);
      };
      async function attempt(addr, tag) {
        const initial = await shot(`sp3-${tag}-start`);
        const field = parseNodes(initial).find((n) => /EditText/.test(n.cls));
        if (!field) return { initial, hadField: false, stillAddress: false, warnings: [], refusal: [] };
        const typed = await typeInto(L, driver, `${tag}-address`, field, addr);
        let xml = await shot(`sp3-${tag}-typed`);
        const btn = parseNodes(xml).find((n) => n.clickable && CONNECT.test(nameOf(n)));
        if (btn) {
          tapNode(btn);
          L.note(`tap ${tag}: "${nameOf(btn)}"`);
        } else L.note(`tap ${tag}: no connect-like button`);
        await sleep(2500);
        xml = await shot(`sp3-${tag}-after-connect`);
        let nodes = parseNodes(xml);
        const warnings = nodes.map(nameOf).filter((t) => t && t.length < 400 && WARN.test(t));
        if (warnings.length > 0 && dumps.length < 8) {
          const acc = nodes.find((n) => n.clickable && ACCEPT.test(nameOf(n)));
          if (acc) {
            tapNode(acc);
            L.note(`tap ${tag} warning: "${nameOf(acc)}"`);
          }
          await sleep(2500);
          xml = await shot(`sp3-${tag}-after-warning`);
          nodes = parseNodes(xml);
        }
        const refusal = nodes
          .map(nameOf)
          .filter((t) => t && /refus|needs? .https|not allowed|not valid|invalid/i.test(t))
          .slice(0, 3);
        const stillAddress = nodes.some((n) => /EditText/.test(n.cls) && n.text.includes("10.0.2.2"));
        return {
          initial,
          xml,
          hadField: true,
          typed: `${typed.method}:${String(typed.verified)}`,
          warnings: warnings.slice(0, 3),
          refusal,
          stillAddress,
        };
      }

      const r1 = await attempt(EMU_ADDR, "try1");
      S.r1 = r1;
      if (!r1.hadField) {
        L.rec("SP-3", "FAIL", { reason: "no address field on the first screen", dumps: dumps.length }, "no address field");
        return;
      }
      let last = r1;
      if (r1.stillAddress && dumps.length <= 4) {
        const r2 = await attempt("10.0.2.2:8082", "try2");
        S.r2 = r2;
        last = r2;
      }
      const pastAddress = last.hadField && !last.stillAddress;

      let signinSeen = false;
      let listSeen = false;
      let xml = last.xml;
      if (pastAddress && hasEditOrPassword(xml)) {
        signinSeen = true;
        S.signinXml = xml;
        const nodes = parseNodes(xml);
        const passField = nodes.find((n) => n.password);
        const emailField = nodes.find((n) => /EditText/.test(n.cls) && !n.password);
        if (emailField) await typeInto(L, driver, "signin-email", emailField, owner.email ?? "");
        if (passField && ownerPassword) await typeInto(L, driver, "signin-password", passField, ownerPassword, true);
        xml = await shot("sp3-signin-filled");
        const go = parseNodes(xml).find((n) => n.clickable && SIGNIN.test(nameOf(n)));
        if (go) tapNode(go);
        await sleep(5000);
        xml = await shot("sp3-after-signin");
      }
      if (pastAddress) listSeen = !hasEditOrPassword(xml) && parseNodes(xml).some((n) => n.clickable);
      S.listXml = listSeen ? xml : null;

      const me = bearer ? await http("GET", `${BASE}/api/v1/me`, { headers: auth }) : { status: null };
      const authStatus = await http("GET", `${BASE}/api/v1/auth/status`);
      const logins = {};
      for (const [tag, origin] of [
        ["sameOrigin", EMU_ADDR],
        ["foreignOrigin", "http://evil.example"],
      ]) {
        const r = await http("POST", `${BASE}/api/v1/auth/login`, { headers: { origin }, body: loginBody });
        logins[tag] = { status: r.status, secureCookie: r.setCookie.some((c) => /;\s*secure/i.test(c)) };
      }
      const pass = pastAddress && (signinSeen || listSeen) && me.status === 200;
      L.rec(
        "SP-3",
        pass ? "PASS" : "FAIL",
        {
          attempts: [r1, S.r2].filter(Boolean).map((a) => ({
            hadField: a.hadField,
            typed: a.typed ?? null,
            stillAddress: a.stillAddress,
            warnings: a.warnings,
            refusal: a.refusal,
          })),
          pastAddress,
          signinFormSeen: signinSeen,
          taskListSeen: listSeen,
          bearerMeStatus: me.status,
          authStatusKeys: keysOf(authStatus.json),
          loginStatuses: logins,
          loginBodyKeys: keysOf(loginBody),
          dumps: dumps.length,
        },
        pass ? "" : "app did not reach a sign-in form or task list with the bearer check passing",
      );
    });

    // SP-2 -------------------------------------------------------------------------------------------
    await guard(L, "SP-2", ["SP-1", "SP-3"], async () => {
      const screens = {
        setup: S.r1?.initial ?? null,
        signin: S.signinXml ?? null,
        tasks: S.listXml ?? null,
        addTask: null,
        settings: null,
      };
      if (S.listXml) {
        const add = parseNodes(S.listXml).find((n) => n.clickable && /add|new|create|^\+$/i.test(nameOf(n)));
        if (add) {
          tapNode(add);
          await sleep(2000);
          screens.addTask = await L.dump(driver, "sp2-add-task");
          sh("input keyevent 4");
          await sleep(1500);
        }
        const back = await L.dump(driver, "sp2-back-to-tasks");
        const set = parseNodes(back).find(
          (n) => n.clickable && (/settings|menu|more|account/i.test(nameOf(n)) || /settings/i.test(n.desc)),
        );
        if (set) {
          tapNode(set);
          await sleep(2000);
          screens.settings = await L.dump(driver, "sp2-settings");
        }
      }
      const reached = Object.fromEntries(Object.entries(screens).map(([k, v]) => [k, v !== null]));
      const stats = Object.fromEntries(
        Object.entries(screens)
          .filter(([, v]) => v !== null)
          .map(([k, v]) => [k, interactiveStats(v)]),
      );
      const reachedCount = Object.values(reached).filter(Boolean).length;
      const unnamed = Object.values(stats).reduce((sum, s) => sum + s.unnamed.length, 0);
      const named = Object.values(stats).reduce((sum, s) => sum + s.named, 0);
      const interactive = Object.values(stats).reduce((sum, s) => sum + s.interactive, 0);
      const notReached = Object.keys(reached).filter((k) => !reached[k]);
      let status;
      if (interactive > 0 && named === 0) status = "FAIL";
      else if (reachedCount < 3) status = "FAIL";
      else if (reachedCount === 5 && unnamed === 0) status = "PASS";
      else status = "PARTIAL";
      L.rec(
        "SP-2",
        status,
        { reached, notReached, interactive, named, unnamed, unnamedSample: Object.values(stats).flatMap((s) => s.unnamed).slice(0, 10) },
        notReached.length ? `not reached: ${notReached.join(", ")}` : "",
      );
    });

    // SP-4 -------------------------------------------------------------------------------------------
    await guard(L, "SP-4", [], async () => {
      const appsAfter = await appsCount();
      const sessions = await http("GET", `${BASE}/api/v1/me/sessions`, { headers: auth });
      const files = sh(`find /data/data/${PKG} -type f 2>/dev/null | head -150`)
        .out.split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
      L.save("sp4-file-names.txt", files.join("\n") + "\n");
      const cookieFiles = files.filter((f) => /Cookies$/.test(f));
      const cookieCounts = cookieFiles.map((f) => Number(sh(`grep -c opentodo_session ${f} 2>/dev/null`).out.trim()) || 0);
      const prefKeys = [];
      for (const f of files.filter((p) => /shared_prefs\/[^/]+\.xml$/.test(p)).slice(0, 10)) {
        const text = sh(`cat ${f}`).out;
        for (const m of text.matchAll(/<(string|long|int|boolean|float) name="([^"]+)"[^>]*>([^<]*)</g)) {
          if (/token|session|cookie|auth/i.test(m[2])) prefKeys.push(`${m[2]} (value length ${String(m[3].length)})`);
        }
      }
      const grew = S.appsBefore.count !== null && appsAfter.count !== null && appsAfter.count > S.appsBefore.count;
      const cookie = cookieCounts.some((c) => c > 0);
      const finding = grew && cookie ? "both" : grew ? "app-token" : cookie ? "cookie" : "unknown";
      L.rec(
        "SP-4",
        "INFO",
        {
          finding,
          appsBeforeCount: S.appsBefore.count,
          appsAfterCount: appsAfter.count,
          appsAfterStatus: appsAfter.status,
          sessionsStatus: sessions.status,
          fileCount: files.length,
          cookieFiles: cookieFiles.length,
          cookieCounts,
          prefKeys,
        },
        `finding ${finding}`,
      );
    });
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
