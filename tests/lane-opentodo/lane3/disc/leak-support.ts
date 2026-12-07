import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { scanDataDir, type DataScan } from "../../../../src/mobile/opentodo/data-scan.js";
import { forceStop } from "../../../../src/mobile/opentodo/display.js";
import { type Kit, sleep } from "../../../../src/mobile/opentodo/kit.js";
import { OT } from "../../../../src/mobile/opentodo/screens.js";
import { smokeSeedFor } from "../../../../src/mobile/opentodo/seed.js";
import { OT_PROXY_PORT } from "../../../../src/mobile/opentodo/fault-proxy.js";
import { shell } from "../../../../src/oracles/adb.js";
import { tapOn } from "../../../../src/mobile/typing.js";
import { PKG } from "../../lane2/helpers.js";
import { DISC_DIR, discLine } from "./support.js";

/**
 * TEMPORARY discovery helpers for the LEAK-001 probes (remove before the PR is marked ready). Record only: every scan is a
 * count of raw-byte matches per file (grep -c -F), no file is read into a note, and nothing is deleted.
 */
export const DATA = `/data/data/${PKG}`;
export const WEBVIEW = `${DATA}/app_webview`;
export const PREFS = `${DATA}/shared_prefs`;

/** The WebView stores the case asks for, as paths under app_webview/Default (directories or one file). */
export const STORES: readonly { readonly label: string; readonly path: string; readonly dir: boolean }[] = [
  { label: "IndexedDB", path: `${WEBVIEW}/Default/IndexedDB`, dir: true },
  { label: "Local Storage", path: `${WEBVIEW}/Default/Local Storage`, dir: true },
  { label: "Cache", path: `${WEBVIEW}/Default/Cache`, dir: true },
  { label: "Service Worker CacheStorage", path: `${WEBVIEW}/Default/Service Worker/CacheStorage`, dir: true },
  { label: "GPUCache", path: `${WEBVIEW}/Default/GPUCache`, dir: true },
  { label: "Cookies", path: `${WEBVIEW}/Default/Cookies`, dir: false },
];

/** Whether a store was scanned, and how: 'scanned' (present, grep ran), 'absent' (no such path) or 'empty'. */
export async function scanStore(label: string, path: string, dir: boolean, sentinel: string): Promise<string> {
  const exists = (await shell(`test -e "${path}" && echo yes; true`)).trim() === "yes";
  if (!exists) return `${label}: absent`;
  if (!dir) {
    const n = (await shell(`grep -c -F -e ${sentinel} "${path}" 2>/dev/null; true`)).trim();
    return `${label}: scanned, file, sentinel lines ${n || "0"}`;
  }
  const scan: DataScan = await scanDataDir(path, [sentinel]);
  if (!scan.readable) return `${label}: scanned, directory not readable or empty`;
  const hits = scan.hits.filter((h) => h.sentinel === sentinel);
  return `${label}: scanned, ${String(scan.files.length)} file(s), hits ${JSON.stringify(hits.map((h) => ({ f: h.file.replace(`${DATA}/`, ""), n: h.count })))}`;
}

/** Every store in STORES, plus the whole data directory and shared_prefs (raw bytes). Returns the lines written. */
export async function scanAll(kit: Kit, sentinel: string, tag: string): Promise<void> {
  for (const s of STORES) {
    discLine(`${tag} ${s.label}`, await scanStore(s.label, s.path, s.dir, sentinel), kit.run.log);
  }
  const prefs = await scanDataDir(PREFS, [sentinel]);
  const prefHits = prefs.hits.filter((h) => h.sentinel === sentinel);
  discLine(`${tag} shared_prefs`, `readable ${String(prefs.readable)}, hits ${String(prefHits.length)}`, kit.run.log);
  const whole = await scanDataDir(DATA, [sentinel]);
  const wholeHits = whole.hits.filter((h) => h.sentinel === sentinel);
  discLine(
    `${tag} whole data dir holders`,
    JSON.stringify(wholeHits.map((h) => ({ f: h.file.replace(`${DATA}/`, ""), n: h.count }))),
    kit.run.log,
  );
}

/** Size and mtime of the IndexedDB leveldb directory (names, sizes, mtimes in epoch seconds). Written to disc/<name>.txt. */
export async function leveldbStat(kit: Kit, name: string): Promise<void> {
  const out = await shell(
    `ls -l --time-style=+%s "${WEBVIEW}/Default/IndexedDB/http_10.0.2.2_18082.indexeddb.leveldb" 2>&1; true`,
  );
  mkdirSync(DISC_DIR, { recursive: true });
  writeFileSync(join(DISC_DIR, `${name}.txt`), out, "utf8");
  discLine(`${name} leveldb listing lines`, String(out.trim().split(/\r?\n/).length), kit.run.log);
}

/** Force-stop, relaunch without clearing data, wait for the first screen to settle, force-stop again. No taps. */
export async function relaunchQuiet(seconds: number): Promise<void> {
  await forceStop(PKG);
  await shell(`am start -n ${PKG}/.MainActivity 2>&1; true`);
  await sleep(seconds * 1000);
  await forceStop(PKG);
}

/**
 * Plain sign out from the account menu (the drawer's account button, SidebarFooter.tsx:68 "Sign out"). The label is taken
 * from a same-step dump, and only the exact text "Sign out" is tapped (not "Sign out everywhere"). Returns false and records a
 * stop when the menu item is not in the dump.
 */
export async function plainSignOut(kit: Kit, name: string): Promise<boolean> {
  const viaProxy = smokeSeedFor(kit.seed, "owner", `http://127.0.0.1:${String(OT_PROXY_PORT)}`);
  await tapOn(browser, OT.openMenu, { ...kit.common, name: "open menu" });
  await sleep(1500);
  await tapOn(browser, OT.account(viaProxy.ownerName), { ...kit.common, name: "account menu" });
  await sleep(1500);
  const menu = await browser.getPageSource();
  mkdirSync(DISC_DIR, { recursive: true });
  writeFileSync(join(DISC_DIR, `${name}-account-menu.xml`), menu, "utf8");
  const exact = /class="android\.view\.MenuItem"[^>]*text="Sign out"/.test(menu);
  discLine(`${name} account menu has exact Sign out MenuItem`, String(exact), kit.run.log);
  if (!exact) return false;
  await browser.$('android=new UiSelector().className("android.view.MenuItem").text("Sign out")').click();
  await sleep(2000);
  // The menu item opens a confirmation dialog (run 47754081620: "Sign out of this device?", buttons Cancel and Sign out).
  // The confirm button is the android.widget.Button with the exact text "Sign out", taken from the same-step dump.
  const dialog = await browser.getPageSource();
  writeFileSync(join(DISC_DIR, `${name}-after-sign-out-tap.xml`), dialog, "utf8");
  const confirm =
    dialog.includes('text="Sign out of this device?"') &&
    /class="android\.widget\.Button"[^>]*text="Sign out"/.test(dialog);
  discLine(`${name} confirmation dialog shown with a Sign out button`, String(confirm), kit.run.log);
  if (!confirm) return false;
  await browser.$('android=new UiSelector().className("android.widget.Button").text("Sign out")').click();
  await sleep(2000);
  discLine(`${name} after the dialog's Sign out tap`, "dump saved", kit.run.log);
  writeFileSync(join(DISC_DIR, `${name}-after-sign-out.xml`), await browser.getPageSource(), "utf8");
  return true;
}
