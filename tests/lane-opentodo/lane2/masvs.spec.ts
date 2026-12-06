import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { shell } from "../../../src/oracles/adb.js";
import { closeKit, login, openApp, openKit, sleep, withCase, type Kit } from "../../../src/mobile/opentodo/kit.js";
import { dumpLogcat } from "../../../src/oracles/adb.js";
import { OT_ROLES } from "../../../src/mobile/opentodo/seed.js";
import { PKG, crashCount, resumedLine, serverTitles } from "./helpers.js";

/**
 * OpenTodo lane 2, group ot-l2-masvs: P3-OT-MASVS-001, P3-OT-MASVS-003 and P3-OT-FILE-001. The owner is on the device.
 * Evidence for the device facts: discovery run 47615556303 (dumpsys package: pkgFlags without ALLOW_BACKUP or DEBUGGABLE;
 * resolver tables list the components that have intent filters).
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

/** Components with intent filters, from AndroidManifest.xml v1.11.0 (the app's own classes; library components are excluded). */
const FILTERED = [
  ".BootReceiver",
  ".CalendarWidget",
  ".CompletedWidget",
  ".MainActivity",
  ".PushReceiver",
  ".QuickAddWidget",
  ".TodayWidget",
  ".UpcomingWidget",
];
/** The only components the manifest exports: MainActivity (android:exported="true") and PushReceiver (exported, token-checked). */
const EXPORTED = [".MainActivity", ".PushReceiver"];

describe("P3-OT-MASVS-001 exported entries match the allowlist and hostile intents do not crash the app", () => {
  it("lists only the manifest's components, has no backup flag, and survives null and oversized SEND and VIEW extras", async () => {
    await withCase(kit, "P3-OT-MASVS-001", async () => {
      const dump = await shell(`dumpsys package ${PKG}`);
      const own = new Set<string>();
      for (const m of dump.matchAll(/app\.opentodo\/(\.[A-Za-z0-9_$]+)/g)) own.add(m[1] ?? "");
      kit.run.log(`components naming the package: ${[...own].sort().join(", ")}`);
      for (const name of own) assert.ok(FILTERED.includes(name), `unexpected component with a filter: ${name}`);
      for (const name of EXPORTED) assert.ok(own.has(name), `${name} is exported and must have its filters`);
      const flags = /pkgFlags=\[([^\]]*)\]/.exec(dump)?.[1] ?? "";
      kit.run.log(`pkgFlags: ${flags}`);
      assert.notEqual(flags, "", "pkgFlags were not read");
      assert.equal(flags.includes("ALLOW_BACKUP"), false, "backup is allowed");
      assert.equal(flags.includes("DEBUGGABLE"), false, "the release build is debuggable");

      await openApp(browser, kit, "owner");
      const before = await serverTitles(kit);
      const pidBefore = (await shell(`pidof ${PKG}; true`)).trim();
      const big = "x".repeat(60_000);
      const fire = async (label: string, command: string): Promise<void> => {
        const out = (await shell(`${command} 2>&1; true`)).trim().replace(/\s+/g, " ").slice(0, 120);
        await sleep(3000);
        kit.run.log(`intent ${label}: ${out}; ${await resumedLine()}`);
      };
      await fire("send, no extras", `am start -n ${PKG}/.MainActivity -a android.intent.action.SEND -t text/plain`);
      await fire(
        "send, 60k text",
        `am start -n ${PKG}/.MainActivity -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT ${big}`,
      );
      await fire(
        "send, 60k subject",
        `am start -n ${PKG}/.MainActivity -a android.intent.action.SEND -t text/plain --es android.intent.extra.SUBJECT ${big}`,
      );
      await fire("view, no data", `am start -n ${PKG}/.MainActivity -a android.intent.action.VIEW`);
      await fire(
        "view, 20k sso code",
        `am start -a android.intent.action.VIEW -d "opentodo://sso?code=${big.slice(0, 20_000)}&state=x" ${PKG}`,
      );
      const crashes = await crashCount();
      kit.run.log(`crash lines for the package: ${String(crashes.fatal)}; ANR lines: ${String(crashes.anr)}`);
      assert.deepEqual(crashes, { fatal: 0, anr: 0 }, "a hostile intent crashed or hung the app");
      assert.notEqual((await shell(`pidof ${PKG}; true`)).trim(), "", "the app process is gone");
      kit.run.log(`pid before ${pidBefore}, after ${(await shell(`pidof ${PKG}; true`)).trim()}`);
      assert.deepEqual(await serverTitles(kit), before, "a hostile intent changed the server's tasks");
    });
  });
});

describe("P3-OT-MASVS-003 no cookie or token value reaches logcat or the proxy log", () => {
  it("counts seeded credentials and cookie shapes across sign-in, sync and sign-out", async () => {
    await withCase(kit, "P3-OT-MASVS-003", async () => {
      await shell("logcat -c; true");
      await openApp(browser, kit, "owner");
      await sleep(5000);
      const owner = await login(kit, "owner");
      assert.equal((await owner.reauth()).status, 200, "reauth");
      assert.equal((await owner.signOutEverywhere()).status, 204, "sign out everywhere");
      await sleep(10_000);
      const log = (await dumpLogcat()).toString("utf8");
      const proxyLog = JSON.stringify(kit.proxy.entries);
      const secrets: string[] = [];
      for (const role of OT_ROLES) {
        const user = kit.seed.users[role];
        secrets.push(user.password, user.apiToken);
      }
      const inLogcat = secrets.filter((s) => s.length >= 8 && log.includes(s)).length;
      const inProxy = secrets.filter((s) => s.length >= 8 && proxyLog.includes(s)).length;
      const cookies = (log.match(/opentodo_session=[A-Za-z0-9._~%-]{8,}/g) ?? []).length;
      const cookiesProxy = (proxyLog.match(/opentodo_session=[A-Za-z0-9._~%-]{8,}/g) ?? []).length;
      const bearer = (log.match(/Bearer\s+[A-Za-z0-9._~+/-]{16,}/g) ?? []).length;
      kit.run.log(
        `counts only: seeded values in logcat ${String(inLogcat)}, in proxy log ${String(inProxy)}; cookie shapes in logcat ${String(cookies)}, in proxy log ${String(cookiesProxy)}; bearer shapes in logcat ${String(bearer)}; logcat ${String(log.length)} chars, ${String(kit.proxy.entries.length)} proxy entries`,
      );
      assert.ok(log.length > 10_000, "logcat was empty: the scan would mean nothing");
      assert.ok(kit.proxy.entries.length > 0, "the proxy saw no request: the scan would mean nothing");
      assert.deepEqual([inLogcat, inProxy, cookies, cookiesProxy, bearer], [0, 0, 0, 0, 0]);
    });
  });
});

describe("P3-OT-FILE-001 hostile SEND intents do not crash the app or create anything", () => {
  it("survives a 1 MB file, an empty file, an odd name and an unreadable content URI, and creates no task", async () => {
    await withCase(kit, "P3-OT-FILE-001", async (c) => {
      c.cleanup.add("device files", async () => {
        await shell("rm -f /sdcard/Download/p3ot-*; true");
      });
      await openApp(browser, kit, "owner");
      const before = await serverTitles(kit);
      await shell(
        "mkdir -p /sdcard/Download; head -c 1048576 /dev/zero | tr '\\0' 'a' > /sdcard/Download/p3ot-big.txt; : > /sdcard/Download/p3ot-empty.txt; echo hi > '/sdcard/Download/p3ot-odd (1) é.txt'; true",
      );
      const cases = [
        ["1 MB text file", "file:///sdcard/Download/p3ot-big.txt", "text/plain"],
        ["zero-byte file", "file:///sdcard/Download/p3ot-empty.txt", "text/plain"],
        ["odd file name", "file:///sdcard/Download/p3ot-odd%20(1)%20%C3%A9.txt", "text/plain"],
        [
          "unreadable content uri",
          "content://com.android.providers.media.documents/document/image%3A999999",
          "image/png",
        ],
        ["unknown content authority", "content://p3ot.no.such.authority/x", "image/jpeg"],
      ] as const;
      for (const [label, uri, type] of cases) {
        const out = (
          await shell(
            `am start -n ${PKG}/.MainActivity -a android.intent.action.SEND -t ${type} --eu android.intent.extra.STREAM '${uri}' 2>&1; true`,
          )
        )
          .trim()
          .replace(/\s+/g, " ")
          .slice(0, 100);
        await sleep(4000);
        kit.run.log(`share ${label}: ${out}; ${await resumedLine()}`);
        await kit.run.snapshot(browser, `share-${label.replace(/\W+/g, "-")}`);
        await shell("input keyevent 4");
        await sleep(1500);
      }
      // am cannot send 100 URIs (one --eu per extra); the many-files part is recorded as not covered in the evidence file.
      const crashes = await crashCount();
      kit.run.log(`crash lines for the package: ${String(crashes.fatal)}; ANR lines: ${String(crashes.anr)}`);
      assert.deepEqual(crashes, { fatal: 0, anr: 0 }, "a hostile share crashed or hung the app");
      assert.notEqual((await shell(`pidof ${PKG}; true`)).trim(), "", "the app process is gone");
      assert.deepEqual(await serverTitles(kit), before, "a share created a task before it was confirmed");
    });
  });
});
