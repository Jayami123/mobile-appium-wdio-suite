import { strict as assert } from "node:assert";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { scanDataDir, shellQuote, type DataScan } from "../../../src/mobile/opentodo/data-scan.js";
import { forceStop } from "../../../src/mobile/opentodo/display.js";
import { closeKit, login, openApp, openKit, sleep, withCase, type Kit } from "../../../src/mobile/opentodo/kit.js";
import { OTX } from "../../../src/mobile/opentodo/lane1-screens.js";
import { OT } from "../../../src/mobile/opentodo/screens.js";
import { removeTasksTitled, sentinel } from "../../../src/mobile/opentodo/sentinel.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { shell } from "../../../src/oracles/adb.js";
import { expectDefect } from "../../../src/mobile/opentodo/expected-defect.js";

/**
 * P3-OT-LEAK-001 (case list section 6): sign out leaves task text in the WebView profile.
 * A task with a sentinel title is shown on the phone (signed in), then the owner signs out everywhere (REST, 204 required).
 * After the sign-out the app is force-stopped and relaunched, and the whole data directory is scanned by raw bytes for the
 * sentinel: app_webview (IndexedDB, Local Storage, Cache, Service Worker CacheStorage, GPUCache, Cookies), shared_prefs and the
 * whole directory. Oracle (case list): pass when no file holds the sentinel after the relaunch; fail when any file holds it,
 * named in the failure message. When only an uncompacted LevelDB .log holds it, the message says so: that is a residue, not a
 * compaction, and the "documented limit" wording is not used for it until a compaction is shown (discovery d3c answers that).
 * This case is RED while the log holds the sentinel. It carries no known-bug marker yet.
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

const DATA = "/data/data/app.opentodo";
const STORES: readonly { readonly label: string; readonly path: string; readonly dir: boolean }[] = [
  { label: "IndexedDB", path: `${DATA}/app_webview/Default/IndexedDB`, dir: true },
  { label: "Local Storage", path: `${DATA}/app_webview/Default/Local Storage`, dir: true },
  { label: "Cache", path: `${DATA}/app_webview/Default/Cache`, dir: true },
  { label: "Service Worker CacheStorage", path: `${DATA}/app_webview/Default/Service Worker/CacheStorage`, dir: true },
  { label: "GPUCache", path: `${DATA}/app_webview/Default/GPUCache`, dir: true },
  { label: "Cookies", path: `${DATA}/app_webview/Default/Cookies`, dir: false },
];

/** Hits in one store: a directory through the data scan, a single file through grep -c (raw bytes). */
async function hitsIn(path: string, dir: boolean, sentinel: string): Promise<{ state: string; hits: string[] }> {
  const exists = (await shell(`test -e ${shellQuote(path)} && echo yes; true`)).trim() === "yes";
  if (!exists) return { state: "absent", hits: [] };
  if (!dir) {
    const n = Number((await shell(`grep -c -F -e ${sentinel} ${shellQuote(path)} 2>/dev/null; true`)).trim() || "0");
    return { state: "scanned", hits: n > 0 ? [path] : [] };
  }
  const scan: DataScan = await scanDataDir(path, [sentinel]);
  if (!scan.readable) return { state: "scanned (empty or unreadable)", hits: [] };
  return {
    state: `scanned, ${String(scan.files.length)} file(s)`,
    hits: scan.hits.filter((h) => h.sentinel === sentinel).map((h) => h.file),
  };
}

describe("P3-OT-LEAK-001 sign out leaves task text in the WebView profile", () => {
  it("sign out everywhere, relaunch, raw-byte scan: no file holds the sentinel", async () => {
    await withCase(kit, "P3-OT-LEAK-001", async (c) => {
      const title = sentinel(c.prefix, "everywhere");
      const owner = await login(kit, "owner");
      c.cleanup.add("remove the sentinel row (signed in again)", async () => {
        await removeTasksTitled(await login(kit, "owner"), title);
      });
      await owner.createTask({ title });
      await openApp(browser, kit, "owner");
      await waitReady(browser, async () => (await browser.$(OTX.task(title)).isDisplayed()) || undefined, {
        what: "the sentinel row on the phone",
        timeoutMs: 120_000,
      });

      const fresh = await login(kit, "owner");
      const out = await fresh.signOutEverywhere();
      assert.equal(out.status, 204, `sign out everywhere answered ${String(out.status)}`);
      // The sign-in form is the app's own state after the revoked session is seen (bounded, no taps).
      await waitReady(browser, async () => (await browser.$(OT.email).isDisplayed()) || undefined, {
        what: "the sign-in form after sign out everywhere",
        timeoutMs: 180_000,
      }).catch(() => undefined);

      await forceStop("app.opentodo");
      await shell("am start -n app.opentodo/.MainActivity 2>&1; true");
      await sleep(60_000);
      await forceStop("app.opentodo");

      const found: string[] = [];
      const states: string[] = [];
      for (const s of STORES) {
        const r = await hitsIn(s.path, s.dir, title);
        states.push(`${s.label}: ${r.state}`);
        found.push(...r.hits);
      }
      const shared = await scanDataDir(`${DATA}/shared_prefs`, [title]);
      found.push(...shared.hits.filter((h) => h.sentinel === title).map((h) => h.file));
      const whole = await scanDataDir(DATA, [title]);
      const wholeFiles = whole.hits.filter((h) => h.sentinel === title).map((h) => h.file);
      const all = [...new Set([...found, ...wholeFiles])];

      const dir = join(process.cwd(), "artifacts", "opentodo", "leak-001");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "stores.txt"), `${states.join("\n")}\n`, "utf8");
      writeFileSync(join(dir, "holders.txt"), `${all.join("\n")}\n`, "utf8");

      const onlyLog = all.length > 0 && all.every((f) => /leveldb\/[^/]*\.log$/.test(f));
      const names = all.map((f) => f.replace(`${DATA}/`, "")).join(", ");
      // The known bug (P3-OT-BUG-003, two observations: runs 48071654796 and 48078836729). The labelled assertion is the only
      // thing inside the marker: it FAILS while the residue exists (the expected defect). If it passes, the marker fails the case
      // (DefectGone), so the marker is removed on purpose when the residue is gone.
      await expectDefect(
        "P3-OT-BUG-003",
        "runs 48071654796 and 48078836729, job p3-ot-l3-leak001; docs/findings/P3-OT-BUG-003-webview-leveldb-residue-after-sign-out.md",
        () => {
          assert.deepEqual(
            all,
            [],
            all.length === 0
              ? ""
              : `FINDING: the sentinel remains after sign out everywhere and a relaunch, in: ${names}` +
                  (onlyLog
                    ? " (only uncompacted LevelDB .log files: a residue, not yet a compaction; no 'documented limit' verdict)"
                    : ""),
          );
        },
        kit.run.log,
      );
    });
  });
});
