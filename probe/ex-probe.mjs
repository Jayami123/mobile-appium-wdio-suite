// PROBE ONLY (never merged). Element X lane: SP-12, SP-10, SP-11, SP-13a, SP-13b-direct, SP-14 (plan v2, section 2.B3).
// Passwords are typed into the app only; they are never written to facts, notes or files.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  Lane, guard, openSession, dryExit, readBadging, readSeedJson, parseNodes, nameOf, names, hasText, byId, firstEdit,
  typeInto, tapNode, sh, sleep, adbRaw, http, keysOf, ROOT, RUN_ID,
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

/** Types the login form on the provider screen and then the credentials. Returns the screens it went through. */
// Dismisses system permission dialogs (for example the keyboard's contacts prompt, "DON'T ALLOW") so they
// cannot be mistaken for the app. Bounded: at most three taps, each followed by a fresh dump.
async function dismissSystemDialogs(driver, step) {
  let xml = "";
  for (let i = 0; i < 3; i += 1) {
    xml = await L.dump(driver, `${step}-sysdialog-${String(i)}`);
    const dont = parseNodes(xml).find((n) => /^don.?t allow$/i.test(nameOf(n)));
    if (!dont) break;
    L.note(`dismiss system dialog ${step}: "${nameOf(dont)}" tapped`);
    tapNode(dont);
    await sleep(2000);
  }
  return xml;
}

// The app is in front only when a node of Element X's own package is in the dump and no system dialog text is.
const appInFront = (xml) => parseNodes(xml).some((n) => n.pkg === PKG) && !parseNodes(xml).some((n) => /^don.?t allow$/i.test(nameOf(n)));

async function signInAsAlice(driver, step) {
  await dismissSystemDialogs(driver, `${step}-pre`);
  let xml = await L.dump(driver, `${step}-start`);
  // The TextView is clickable="false" inside a clickable parent; tapNode uses bounds, so match by text only.
  const manual = parseNodes(xml).find((n) => /^sign in manually$/i.test(nameOf(n)));
  if (manual) {
    tapNode(manual);
    await sleep(3000);
  }
  for (let i = 0; i < 5 && !hasText(await L.dump(driver, `${step}-wait-provider`), /enter your account provider/i); i += 1) {
    await sleep(2000);
  }
  xml = await L.dump(driver, `${step}-provider`);
  const server = parseNodes(xml).find(byId("change_server-server")) ?? parseNodes(xml).find(firstEdit());
  if (server) await typeInto(L, driver, `${step}-server`, server, PUBLIC);
  xml = await L.dump(driver, `${step}-provider-typed`);
  const cont = parseNodes(xml).find(byId("login-continue"));
  if (cont) tapNode(cont);
  await sleep(4000);
  xml = await L.dump(driver, `${step}-after-provider`);
  const user = parseNodes(xml).find(byId("login-email_username"));
  if (user) {
    await typeInto(L, driver, `${step}-user`, user, "qa-alice");
    const pass = parseNodes(await L.dump(driver, `${step}-login-form`)).find(byId("login-password"));
    if (pass && alicePassword) await typeInto(L, driver, `${step}-password`, pass, alicePassword, true);
    xml = await L.dump(driver, `${step}-login-filled`);
    const go = parseNodes(xml).find(byId("login-continue"));
    if (go) tapNode(go);
    await sleep(6000);
    xml = await L.dump(driver, `${step}-after-login`);
    if (hasText(xml, ERROR_TEXT)) {
      const u2 = parseNodes(xml).find(byId("login-email_username"));
      if (u2) await typeInto(L, driver, `${step}-user-retry`, u2, aliceId);
      const go2 = parseNodes(xml).find(byId("login-continue"));
      if (go2) tapNode(go2);
      await sleep(6000);
      xml = await L.dump(driver, `${step}-after-retry`);
    }
  }
  return xml;
}

async function main() {
  const app = { appPackage: PKG, appActivity: badging.activity };
  let driver = null;
  try {
    driver = await openSession(app);
    L.note("driver session opened");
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

    // SP-10 --------------------------------------------------------------------------------------
    await guard(L, "SP-10", ["SP-12"], async () => {
      if (!driver) throw new Error("no driver session");
      const xml0 = await signInAsAlice(driver, "sp10");
      const xml = await dismissSystemDialogs(driver, "sp10-post");
      S.afterLogin = xml;
      const front = appInFront(xml);
      const stillLogin = parseNodes(xml).some((n) => ["login-password", "login-continue", "change_server-server"].includes(n.id.split("/").pop()) || /enter your account provider/i.test(nameOf(n)));
      const errors = names(xml, 200).filter((t) => ERROR_TEXT.test(t)).slice(0, 3);
      // Welcome and provider screens must be gone too; a welcome screen is not a successful login.
      const onWelcome = parseNodes(xml).some((n) => /^(Be in your element|Sign in manually|Sign in with QR code|Create account)$/i.test(nameOf(n)));
      // PASS needs Element X's own package in front (a system dialog is not the app) and no login, welcome or error screen.
      const pass = front && !stillLogin && !onWelcome && errors.length === 0;
      L.rec(
        "SP-10",
        pass ? "PASS" : "FAIL",
        { appInFront: front, stillOnLoginOrProvider: stillLogin, onWelcomeScreen: onWelcome, errorTexts: errors, screenTitles: names(xml, 6), serverFieldSentPublicAddress: PUBLIC, firstDumpTitles: names(xml0, 6) },
        pass ? "" : "app not in front, or still on the welcome, provider or login form, or an error text was shown",
      );
    });

    // SP-11 --------------------------------------------------------------------------------------
    await guard(L, "SP-11", ["SP-10"], async () => {
      await dismissSystemDialogs(driver, "sp11-pre");
      const steps = [];
      let reached = false;
      for (let i = 1; i <= 12; i += 1) {
        const xml = await L.dump(driver, `sp11-step-${String(i)}`);
        const nodes = parseNodes(xml);
        if (nodes.some((n) => nameOf(n) === "Chats")) {
          reached = true;
          steps.push({ i, reachedChats: true });
          break;
        }
        let chosen = null;
        for (const re of PRIORITY) {
          chosen = nodes.find((n) => n.clickable && re.test(nameOf(n))) ?? null;
          if (chosen) break;
        }
        steps.push({ i, titles: names(xml, 4), tapped: chosen ? nameOf(chosen) : null });
        if (chosen) {
          tapNode(chosen);
          await sleep(3000);
        } else await sleep(2000);
      }
      L.rec(
        "SP-11",
        reached ? "PASS" : "FAIL",
        { steps, reachedChats: reached },
        reached ? "" : "Chats not reached within 12 steps",
      );
    });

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
      if (S.loggedOut) await signInAsAlice(driver, "sp13b-relogin");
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
    await guard(L, "SP-14", ["SP-12"], async () => {
      await dismissSystemDialogs(driver, "sp14-pre");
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
