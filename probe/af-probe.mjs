// PROBE ONLY (never merged). Artefact lane: SP-6, SP-7, SP-8, SP-9 (plan v2, section 2.B3). One run only: it explores.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  Lane, guard, openSession, dryExit, readBadging, parseNodes, nameOf, names, fingerprint, firstEdit, adbRaw,
  clearLogcat, crashCheck, tapNode, sh, sleep,
} from "./lib.mjs";

dryExit("af");

const L = new Lane("af");
const readOr = (file) => (existsSync(file) ? readFileSync(file, "utf8") : "");
const badgingPath = join(L.dir, "badging.txt");
const badging = existsSync(badgingPath)
  ? readBadging(badgingPath)
  : { pkg: null, activity: null, versionName: null, permissions: [], nativeCode: null };
const PKG = badging.pkg;
const ACT = badging.activity;
const apksig = readOr(join(L.dir, "apksigner.txt"));
const SAMPLES = [
  ["sample.pdf", "application/pdf"],
  ["sample.txt", "text/plain"],
  ["sample.png", "image/png"],
  ["sample.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ["sample-bad.pdf", "application/pdf"],
];
const sha256Buf = (buf) => createHash("sha256").update(buf).digest("hex");
const sha256Dev = (path) => sh(`sha256sum ${path}`).out.split(" ")[0].trim();
const launcherStart = () => sh(`am start -W -n ${PKG}/${ACT}`);
const viewFile = (file, mime) => sh(`am start -W -a android.intent.action.VIEW -d file:///sdcard/Download/${file} -t ${mime} -p ${PKG}`);
const back = () => sh("input keyevent 4");

async function main() {
  const app = { appPackage: PKG, appActivity: ACT };
  let driver = null;
  try {
    driver = await openSession(app);
    L.note("driver session opened");
  } catch (e) {
    L.note(`driver session failed: ${String(e?.message ?? e).slice(0, 200)}`);
  }
  try {
    // SP-6 -----------------------------------------------------------------------------------------
    await guard(L, "SP-6", [], async () => {
      const internet = badging.permissions.includes("android.permission.INTERNET");
      const debugCert = /Android Debug/.test(apksig);
      const actions = [];
      for (let i = 1; i <= 3; i += 1) {
        sh(`am force-stop ${PKG}`);
        clearLogcat();
        const out = launcherStart().out;
        await sleep(8000);
        await L.dump(driver, `sp6-cold-${String(i)}`);
        const c = crashCheck(PKG);
        actions.push({ kind: "cold", i, refused: /Error:/.test(out), crash: c.crash, anr: c.anr });
        clearLogcat();
      }
      for (const [file, mime] of SAMPLES) {
        clearLogcat();
        const out = viewFile(file, mime).out;
        await sleep(6000);
        const intentXml = await L.dump(driver, `sp6-intent-${file.replace(/[^a-z0-9]/gi, "-")}`);
        const c = crashCheck(PKG);
        // The app shows "This one won't open" (EACCES on sdcard) when it cannot read the file: that is a refusal, not an open.
        const uiRefused = /won't open|EACCES|Permission denied/i.test(intentXml);
        actions.push({ kind: "intent", file, refused: /Error:/.test(out) || uiRefused, uiRefused, crash: c.crash, anr: c.anr });
        clearLogcat();
      }
      const crashes = actions.filter((a) => a.crash || a.anr).length;
      const refused = actions.filter((a) => a.refused).length;
      const status = crashes > 0 ? "FAIL" : refused > 0 ? "PARTIAL" : "PASS";
      L.rec(
        "SP-6",
        status,
        {
          actions: actions.length,
          crashOrAnr: crashes,
          refused,
          internetPermission: internet,
          permissionCount: badging.permissions.length,
          nativeCode: badging.nativeCode,
          signerDebugCert: debugCert,
          detail: actions.map((a) => `${a.kind}${a.file ? ":" + a.file : "#" + String(a.i)} crash=${String(a.crash)} anr=${String(a.anr)} refused=${String(a.refused)}`),
        },
        status === "PASS" ? "" : `${String(crashes)} crash or ANR action(s), ${String(refused)} refused`,
      );
    });

    // SP-7 -----------------------------------------------------------------------------------------
    const passes = [];
    let lastSettingsXml = null;
    await guard(L, "SP-7", ["SP-6"], async () => {
      let anyCrash = false;
      for (let p = 1; p <= 3; p += 1) {
        sh(`am force-stop ${PKG}`);
        clearLogcat();
        launcherStart();
        await sleep(8000);
        const home = await L.dump(driver, `sp7-p${String(p)}-home`);
        viewFile("sample.pdf", "application/pdf");
        await sleep(6000);
        const viewer = await L.dump(driver, `sp7-p${String(p)}-viewer`);
        const editNode = parseNodes(viewer).find((n) => n.clickable && /edit|annot|pen|draw|text/i.test(nameOf(n)));
        if (editNode) tapNode(editNode);
        await sleep(3000);
        const editor = await L.dump(driver, `sp7-p${String(p)}-editor`);
        back();
        await sleep(2500);
        const back2 = parseNodes(await L.dump(driver, `sp7-p${String(p)}-after-back`));
        const setNode = back2.find((n) => n.clickable && /settings|menu|more|options/i.test(nameOf(n)));
        if (setNode) tapNode(setNode);
        await sleep(3000);
        const settings = await L.dump(driver, `sp7-p${String(p)}-settings`);
        lastSettingsXml = settings;
        const c = crashCheck(PKG);
        anyCrash = anyCrash || c.crash || c.anr;
        passes.push({ home, viewer, editor, settings, crash: c.crash || c.anr });
        clearLogcat();
      }
      const screens = ["home", "viewer", "editor", "settings"];
      const sets = Object.fromEntries(
        screens.map((s, idx) => {
          const perPass = passes.map((ps) => new Set(fingerprint(Object.values(ps)[idx])));
          const common = [...perPass[0]].filter((x) => perPass.every((set) => set.has(x)));
          return [s, common];
        }),
      );
      const stable = screens.filter((s) => sets[s].length >= 1);
      const status = anyCrash || stable.length <= 2 ? "FAIL" : stable.length === 4 ? "PASS" : "PARTIAL";
      L.save("sp7-fingerprints.json", JSON.stringify({ perPassScreens: passes.map((ps) => ({ names: Object.fromEntries(screens.map((s, idx) => [s, names(Object.values(ps)[idx], 60)])) })), stableSelectors: sets }, null, 2));
      L.rec(
        "SP-7",
        status,
        { stableScreens: stable, stableCount: stable.length, crashInAnyPass: anyCrash, selectorsPerStableScreen: Object.fromEntries(stable.map((s) => [s, sets[s].length])) },
        `${String(stable.length)} of 4 screens stable in all 3 passes`,
      );
    });

    // SP-8 -----------------------------------------------------------------------------------------
    await guard(L, "SP-8", [], async () => {
      const path = "/sdcard/Download/sample.txt";
      const t0 = Date.now();
      const timeline = [];
      const rec = (label) => timeline.push({ label, t: Number(((Date.now() - t0) / 1000).toFixed(1)), sha256: sha256Dev(path), mtime: sh(`stat -c %Y ${path}`).out.trim() });
      sh(`am force-stop ${PKG}`);
      rec("before-open");
      viewFile("sample.txt", "text/plain");
      await sleep(5000);
      const xmlOpen = await L.dump(driver, "sp8-open");
      rec("5s-after-open");
      const field = parseNodes(xmlOpen).find(firstEdit());
      if (field) {
        tapNode(field);
        await sleep(800);
        sh("input text x");
        await sleep(2000);
        await L.dump(driver, "sp8-after-edit");
        rec("after-edit");
      }
      sh("input keyevent 3");
      await sleep(5000);
      rec("after-home-5s");
      viewFile("sample.txt", "text/plain");
      await sleep(5000);
      rec("after-relaunch");
      back();
      await sleep(3000);
      rec("after-back");
      const base = timeline[0].sha256;
      const firstChange = timeline.find((s) => s.label !== "before-open" && s.sha256 !== base);
      let finding;
      if (!field) finding = "editor-not-reached";
      else if (!firstChange) finding = "not-written";
      else if (firstChange.label === "after-edit") finding = "written-on-edit";
      else if (firstChange.label === "after-home-5s") finding = "written-on-pause";
      else if (firstChange.label === "after-back") finding = "written-on-close";
      else finding = `written-on-${firstChange.label}`;
      L.save("sp8-timeline.json", JSON.stringify(timeline, null, 2));
      L.rec("SP-8", "INFO", { finding, editFieldFound: Boolean(field), changes: timeline.filter((s) => s.sha256 !== base).map((s) => s.label) }, `finding ${finding}`);
    });

    // SP-9 -----------------------------------------------------------------------------------------
    await guard(L, "SP-9", [], async () => {
      const lockNodes = lastSettingsXml ? parseNodes(lastSettingsXml).filter((n) => /lock|biometric|fingerprint|pin/i.test(nameOf(n))).map(nameOf).slice(0, 5) : null;
      const finger = adbRaw(["emu", "finger", "touch", "1"], 30000);
      const fingerOut = finger.out.toString("utf8").trim().slice(0, 200);
      viewFile("sample.pdf", "application/pdf");
      await sleep(4000);
      sh("input keyevent 187");
      await sleep(2500);
      const recents = adbRaw(["exec-out", "screencap", "-p"], 60000).out;
      sh("input keyevent 3");
      await sleep(2500);
      const blank = adbRaw(["exec-out", "screencap", "-p"], 60000).out;
      const recentsHash = sha256Buf(recents);
      const blankHash = sha256Buf(blank);
      L.rec(
        "SP-9",
        "INFO",
        {
          lockSettingNames: lockNodes,
          fingerprintCommandOk: finger.ok,
          fingerprintOutput: fingerOut,
          recentsBytes: recents.length,
          blankBytes: blank.length,
          recentsSha256: recentsHash,
          blankSha256: blankHash,
          recentsDiffersFromBlank: recentsHash !== blankHash,
        },
        "INFO only: fingerprint enrolment is not scripted",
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
