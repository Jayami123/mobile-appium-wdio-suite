import { browser } from "@wdio/globals";
import { dumpLogcat, shell } from "../../../src/oracles/adb.js";
import {
  displaySize,
  interactive,
  nameOf,
  outsideDisplay,
  parseNodes,
  smallTargets,
  unnamed,
} from "../../../src/mobile/opentodo/a11y-audit.js";
import {
  density,
  forceStop,
  getSystem,
  restoreSystem,
  setFontScale,
  setRotation,
} from "../../../src/mobile/opentodo/display.js";
import { closeKit, firstLine, login, openApp, openKit, sleep, type Kit } from "../../../src/mobile/opentodo/kit.js";
import { OTX } from "../../../src/mobile/opentodo/lane1-screens.js";
import { OT_PROXY_PORT } from "../../../src/mobile/opentodo/fault-proxy.js";
import { smokeSeedFor } from "../../../src/mobile/opentodo/seed.js";
import { signInSteps } from "../../../src/mobile/opentodo/screens.js";
import { OT } from "../../../src/mobile/opentodo/screens.js";
import { runPrefix, sentinel } from "../../../src/mobile/opentodo/sentinel.js";
import { tapOn } from "../../../src/mobile/typing.js";

/**
 * TEMPORARY discovery for OpenTodo lane 2 (plan note docs/plans/2026-12-06-p3-ot-lane2.md, "Needs from discovery").
 * It records what the app and the device do and asserts nothing: every probe is wrapped, a failed probe is logged by its
 * name and the walk goes on. It is removed before the first counted push (CLAUDE.md probe exception).
 * Logged: names, counts, statuses and timings. Never a body, a header, a cookie or a credential.
 */
let kit: Kit;
const PKG = "app.opentodo";

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

async function probe(name: string, fn: () => Promise<unknown>): Promise<void> {
  kit.run.log(`probe: ${name}`);
  const started = Date.now();
  try {
    const note = await fn();
    kit.run.log(`probe ${name}: ${typeof note === "string" ? note : "done"} (${String(Date.now() - started)} ms)`);
  } catch (error) {
    kit.run.log(`probe ${name} FAILED: ${firstLine(error)} (${String(Date.now() - started)} ms)`);
  }
}

async function audit(label: string): Promise<string> {
  const source = await browser.getPageSource();
  const nodes = parseNodes(source);
  const ia = interactive(nodes, PKG);
  const size = displaySize(source) ?? { width: 0, height: 0 };
  const dpi = await density();
  const bad = unnamed(ia);
  const small = smallTargets(ia, dpi);
  const out = outsideDisplay(ia, size);
  kit.run.log(
    `audit ${label}: density ${String(dpi)}, display ${String(size.width)}x${String(size.height)}, interactive ${String(ia.length)}`,
  );
  for (const n of bad) kit.run.log(`  unnamed: ${n.cls.split(".").pop() ?? ""} ${JSON.stringify(n.bounds)}`);
  for (const t of small) kit.run.log(`  small: "${t.name}" ${t.cls} ${String(t.widthDp)}x${String(t.heightDp)} dp`);
  for (const n of out) kit.run.log(`  outside: "${nameOf(n)}" ${JSON.stringify(n.bounds)}`);
  await kit.run.snapshot(browser, `audit-${label}`);
  return `${String(ia.length)} interactive, ${String(bad.length)} unnamed, ${String(small.length)} small, ${String(out.length)} outside`;
}

const texts = async (): Promise<string> =>
  parseNodes(await browser.getPageSource())
    .filter((n) => n.pkg === PKG && nameOf(n) !== "")
    .map((n) => `${n.cls.split(".").pop() ?? ""}:${nameOf(n).slice(0, 40)}`)
    .join(" | ");

const resumed = async (): Promise<string> =>
  (await shell(`dumpsys activity activities | grep -E "mResumedActivity|topResumedActivity" | head -2; true`))
    .trim()
    .replace(/\s+/g, " ");

async function reSignInIfShown(label: string): Promise<void> {
  const shown = await browser.$(OT.email).isDisplayed();
  kit.run.log(`after ${label}: sign-in form shown ${String(shown)}; texts ${(await texts()).slice(0, 100)}`);
  if (!shown) return;
  const viaProxy = smokeSeedFor(kit.seed, "owner", `http://127.0.0.1:${String(OT_PROXY_PORT)}`);
  for (const step of signInSteps(browser, viaProxy, kit.common)) await kit.run.step(browser, step);
  await sleep(4000);
  kit.run.log(`after re-sign-in: ${(await texts()).slice(0, 100)}`);
}

async function restartToInbox(): Promise<void> {
  await forceStop(PKG);
  await shell(`am start -n ${PKG}/.MainActivity`);
  await sleep(5000);
  await reSignInIfShown("restart-to-inbox");
}

describe("P3-OT lane 2 discovery (records, never asserts)", () => {
  const prefix = runPrefix(process.env["GITHUB_RUN_ID"] ?? "local", "disc2");
  it("records the device, the package and the screens", async () => {
    await probe("device", async () => {
      const parts = [
        `density ${(await shell("wm density")).trim().replace(/\s+/g, " ")}`,
        `size ${(await shell("wm size")).trim().replace(/\s+/g, " ")}`,
        `rotation accel=${await getSystem("accelerometer_rotation")} user=${await getSystem("user_rotation")}`,
        `font_scale=${await getSystem("font_scale")}`,
        `night ${(await shell("cmd uimode night")).trim().replace(/\s+/g, " ")}`,
      ];
      return parts.join("; ");
    });

    await probe("package-flags", async () => {
      const dump = await shell(`dumpsys package ${PKG}`);
      const lines = dump.split(/\r?\n/);
      const comps = new Set<string>();
      for (const l of lines) for (const m of l.matchAll(/app\.opentodo\/(\.?[A-Za-z0-9_.$]+)/g)) comps.add(m[1] ?? "");
      kit.run.log(`package components named: ${[...comps].sort().join(", ")}`);
      const flags = lines
        .filter((l) => /\b(flags|pkgFlags|privateFlags)=|allowBackup|ALLOW_BACKUP|exported/i.test(l))
        .map((l) => l.trim().slice(0, 160));
      for (const f of flags.slice(0, 12)) kit.run.log(`  flag line: ${f}`);
      const sections = lines.filter((l) =>
        /Resolver Table|Receiver Resolver|Service Resolver|Provider Resolver|Non-Data Actions|Schemes:|Mime Types/.test(
          l,
        ),
      );
      kit.run.log(`resolver sections: ${sections.map((s) => s.trim()).join(" / ")}`);
      return `${String(lines.length)} lines`;
    });

    await openApp(browser, kit, "owner");
    await kit.run.snapshot(browser, "inbox");

    await probe("a11y-inbox", () => audit("inbox"));
    await probe("texts-inbox", texts);
    await probe("a11y-add-dialog", async () => {
      await tapOn(browser, OTX.addTaskOpen, { ...kit.common, name: "add task (bottom bar)" });
      await sleep(1500);
      return audit("add-dialog");
    });

    await probe("quick-add-rotation", async () => {
      const typed = sentinel(prefix, "rot");
      await browser.$(OTX.dialogInput).setValue(typed);
      const before = await browser.$(OTX.dialogInput).getText();
      const previous = [await getSystem("accelerometer_rotation"), await getSystem("user_rotation")];
      try {
        await setRotation(1);
        await sleep(4000);
        await kit.run.snapshot(browser, "after-rotate");
        const present = await browser.$(OTX.dialogInput).isExisting();
        const after = present ? await browser.$(OTX.dialogInput).getText() : "(dialog gone)";
        return `before "${before}" after "${after}" dialog present ${String(present)}; activity ${await resumed()}`;
      } finally {
        await restoreSystem("user_rotation", previous[1] ?? "null");
        await restoreSystem("accelerometer_rotation", previous[0] ?? "null");
        await shell("settings put system user_rotation 0");
        await sleep(2000);
      }
    });
    await probe("close-dialog", async () => {
      if (await browser.$(OTX.dialogClose).isExisting()) await browser.$(OTX.dialogClose).click();
      await sleep(1000);
      return texts();
    });

    await probe("a11y-today", async () => {
      await tapOn(browser, OTX.destination("Today"), { ...kit.common, name: "Today" });
      await sleep(2000);
      return audit("today");
    });
    await probe("a11y-upcoming", async () => {
      await tapOn(browser, OTX.destination("Upcoming"), { ...kit.common, name: "Upcoming" });
      await sleep(2000);
      return audit("upcoming");
    });
    await probe("a11y-search", async () => {
      await tapOn(browser, OTX.destination("Search"), { ...kit.common, name: "Search" });
      await sleep(2000);
      return audit("search");
    });
    await probe("a11y-inbox-again", async () => {
      await tapOn(browser, OTX.destination("Inbox"), { ...kit.common, name: "Inbox" });
      await sleep(2000);
      return audit("inbox-2");
    });

    await probe("font-scale-2", async () => {
      const previous = await getSystem("font_scale");
      try {
        await setFontScale("2.0");
        await sleep(4000);
        return await audit("inbox-font2");
      } finally {
        await restoreSystem("font_scale", previous);
        await sleep(2000);
      }
    });

    await probe("dark-mode", async () => {
      const before = (await shell("cmd uimode night")).trim();
      try {
        await shell("cmd uimode night yes");
        await sleep(4000);
        await kit.run.snapshot(browser, "dark-inbox");
        await tapOn(browser, OTX.destination("Today"), { ...kit.common, name: "Today" });
        await sleep(3000);
        await kit.run.snapshot(browser, "dark-today");
        return `before: ${before}; after: ${(await shell("cmd uimode night")).trim()}`;
      } finally {
        await shell("cmd uimode night no");
        await sleep(3000);
      }
    });

    await probe("light-today-and-inbox", async () => {
      await tapOn(browser, OTX.destination("Today"), { ...kit.common, name: "Today" });
      await sleep(3000);
      await kit.run.snapshot(browser, "light-today");
      await tapOn(browser, OTX.destination("Inbox"), { ...kit.common, name: "Inbox" });
      await sleep(3000);
      await kit.run.snapshot(browser, "light-inbox");
    });

    await probe("settings-and-lock", async () => {
      await browser.$(OT.openMenu).click();
      await sleep(1500);
      await kit.run.snapshot(browser, "drawer");
      const user = kit.seed.users.owner;
      await tapOn(browser, OT.account(user.name), { ...kit.common, name: "account" });
      await tapOn(browser, OT.settingsMenuItem, { ...kit.common, name: "settings item" });
      await sleep(2000);
      kit.run.log(`settings top: ${await texts()}`);
      for (let i = 0; i < 4; i += 1) {
        await shell("input swipe 160 500 160 150 300");
        await sleep(1200);
        kit.run.log(`settings scroll ${String(i + 1)}: ${await texts()}`);
        await kit.run.snapshot(browser, `settings-scroll-${String(i + 1)}`);
      }
      const hits = await browser.$$(`android=new UiSelector().textContains("ncrypt")`);
      return `nodes mentioning ncrypt: ${String(hits.length)}`;
    });
  });

  it("records the back stack, the intents and the share path", async () => {
    await probe("back-stack", async () => {
      await restartToInbox();
      const trail: string[] = [`start ${await resumed()}`];
      await browser.$(OT.openMenu).click();
      await sleep(1500);
      trail.push(`menu open: ${(await texts()).slice(0, 80)}`);
      await shell("input keyevent 4");
      await sleep(1500);
      trail.push(`after back 1: activity ${await resumed()}; ${(await texts()).slice(0, 80)}`);
      await tapOn(browser, OTX.addTaskOpen, { ...kit.common, name: "add task (bottom bar)" });
      await sleep(1500);
      await shell("input keyevent 4");
      await sleep(1500);
      trail.push(
        `after back 2 (dialog): activity ${await resumed()}; dialog ${String(await browser.$(OTX.dialog).isExisting())}`,
      );
      await shell("input keyevent 4");
      await sleep(2500);
      trail.push(`after back at root: activity ${await resumed()}`);
      await shell(`am start -n ${PKG}/.MainActivity`);
      await sleep(4000);
      trail.push(`resumed: activity ${await resumed()}`);
      await shell("input keyevent 4");
      await sleep(2500);
      trail.push(`after back again: activity ${await resumed()}`);
      for (const line of trail) kit.run.log(`  back-stack: ${line}`);
      return `${String(trail.length)} steps`;
    });

    await probe("intents", async () => {
      const big = "x".repeat(100_000);
      const outcomes: string[] = [];
      const fire = async (label: string, command: string): Promise<void> => {
        const out = (await shell(`${command} 2>&1; true`)).trim().replace(/\s+/g, " ").slice(0, 140);
        await sleep(2500);
        outcomes.push(`${label}: ${out}; focus ${await resumed()}`);
      };
      await fire("send-null", `am start -n ${PKG}/.MainActivity -a android.intent.action.SEND -t text/plain`);
      await fire(
        "send-100k",
        `am start -n ${PKG}/.MainActivity -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT ${big}`,
      );
      await fire("view-null", `am start -n ${PKG}/.MainActivity -a android.intent.action.VIEW`);
      await fire(
        "view-sso-big",
        `am start -a android.intent.action.VIEW -d "opentodo://sso?code=${big.slice(0, 20_000)}" ${PKG}`,
      );
      for (const o of outcomes) kit.run.log(`  intent ${o}`);
      const log = (await dumpLogcat()).toString("utf8");
      kit.run.log(
        `logcat FATAL EXCEPTION lines for the package: ${String((log.match(new RegExp(`FATAL EXCEPTION[\\s\\S]{0,200}${PKG}`, "g")) ?? []).length)}; ANR lines: ${String((log.match(/ANR in app\.opentodo/g) ?? []).length)}`,
      );
    });

    await probe("share-files", async () => {
      await shell(
        "mkdir -p /sdcard/Download; head -c 1048576 /dev/zero | tr '\\0' 'a' > /sdcard/Download/p3ot-big.txt; : > /sdcard/Download/p3ot-empty.txt; echo hi > '/sdcard/Download/p3ot odd (1) é.txt'; true",
      );
      const outcomes: string[] = [];
      for (const [label, uri, type] of [
        ["big-text-file", "file:///sdcard/Download/p3ot-big.txt", "text/plain"],
        ["empty-file", "file:///sdcard/Download/p3ot-empty.txt", "text/plain"],
        ["odd-name", "file:///sdcard/Download/p3ot%20odd%20(1)%20%C3%A9.txt", "text/plain"],
        ["unreadable-content", "content://com.android.providers.media.documents/document/image%3A999999", "image/png"],
      ] as const) {
        const out = (
          await shell(
            `am start -n ${PKG}/.MainActivity -a android.intent.action.SEND -t ${type} --eu android.intent.extra.STREAM ${uri} 2>&1; true`,
          )
        )
          .trim()
          .replace(/\s+/g, " ")
          .slice(0, 120);
        await sleep(3000);
        outcomes.push(`${label}: ${out}; focus ${await resumed()}; texts ${(await texts()).slice(0, 120)}`);
        await kit.run.snapshot(browser, `share-${label}`);
        await shell("input keyevent 4");
        await sleep(1000);
      }
      for (const o of outcomes) kit.run.log(`  share ${o}`);
      await shell("rm -f /sdcard/Download/p3ot-*; true");
    });
  });

  it("records the offline queue, the held request, the double tap and process death", async () => {
    await probe("net-offline-queue", async () => {
      const from = kit.proxy.entries.length;
      kit.proxy.setMode("block");
      const titles: string[] = [];
      for (let i = 1; i <= 3; i += 1) {
        await tapOn(browser, OTX.addTaskOpen, { ...kit.common, name: "add task (bottom bar)" });
        await sleep(1000);
        const t = sentinel(prefix, `q${String(i)}`);
        titles.push(t);
        await browser.$(OTX.dialogInput).setValue(t);
        await tapOn(browser, OTX.dialogSubmit, { ...kit.common, name: "add task (dialog)" });
        await sleep(1500);
      }
      kit.run.log(`offline queue: proxy saw ${String(kit.proxy.entries.length - from)} request(s) while blocked`);
      await forceStop(PKG);
      kit.proxy.setMode("pass");
      await shell(`am start -n ${PKG}/.MainActivity`);
      await sleep(5000);
      await reSignInIfShown("kill and restore");
      const started = Date.now();
      let seen = 0;
      while (Date.now() - started < 60_000 && seen < titles.length) {
        await sleep(3000);
        const list = (await (await login(kit, "owner")).listTasks()).body as { tasks?: { title?: string }[] };
        seen = (list.tasks ?? []).filter((t) => titles.includes(t.title ?? "")).length;
      }
      return `after kill and restore: ${String(seen)} of ${String(titles.length)} on the server after ${String(Date.now() - started)} ms`;
    });

    await probe("net-hold-reset", async () => {
      kit.proxy.setMode("hold");
      await tapOn(browser, OTX.addTaskOpen, { ...kit.common, name: "add task (bottom bar)" }).catch(() => undefined);
      await sleep(1000);
      const t = sentinel(prefix, "hold");
      if (await browser.$(OTX.dialogInput).isExisting()) {
        await browser.$(OTX.dialogInput).setValue(t);
        await tapOn(browser, OTX.dialogSubmit, { ...kit.common, name: "add task (dialog)" });
      }
      await sleep(8000);
      kit.run.log(`held requests: ${String(kit.proxy.heldCount())}`);
      kit.run.log(`reset ${String(kit.proxy.resetHeld())} held request(s)`);
      kit.proxy.setMode("pass");
      const started = Date.now();
      let count = 0;
      while (Date.now() - started < 60_000 && count === 0) {
        await sleep(3000);
        const list = (await (await login(kit, "owner")).listTasks()).body as { tasks?: { title?: string }[] };
        count = (list.tasks ?? []).filter((x) => x.title === t).length;
      }
      return `after reset and restore: ${String(count)} task(s) titled hold after ${String(Date.now() - started)} ms`;
    });

    await probe("double-tap-add", async () => {
      const t = sentinel(prefix, "dbl");
      await tapOn(browser, OTX.addTaskOpen, { ...kit.common, name: "add task (bottom bar)" });
      await sleep(1000);
      await browser.$(OTX.dialogInput).setValue(t);
      const button = await browser.$(OTX.dialogSubmit);
      const loc = await button.getLocation();
      const sz = await button.getSize();
      const x = Math.round(loc.x + sz.width / 2);
      const y = Math.round(loc.y + sz.height / 2);
      await shell(`input tap ${String(x)} ${String(y)} & input tap ${String(x)} ${String(y)} & wait; true`);
      await sleep(8000);
      const list = (await (await login(kit, "owner")).listTasks()).body as { tasks?: { title?: string }[] };
      return `tasks titled dbl: ${String((list.tasks ?? []).filter((x) => x.title === t).length)}`;
    });

    await probe("process-death", async () => {
      const out: string[] = [];
      out.push(
        `trim: ${(await shell(`am send-trim-memory ${PKG} RUNNING_CRITICAL 2>&1; true`)).trim().replace(/\s+/g, " ").slice(0, 100)}`,
      );
      await sleep(2000);
      out.push(`pid after trim: ${(await shell(`pidof ${PKG}; true`)).trim()}`);
      await shell("input keyevent 3");
      await sleep(1500);
      out.push(
        `am kill: ${(await shell(`am kill ${PKG} 2>&1; true`)).trim().slice(0, 60)}; pid after: ${(await shell(`pidof ${PKG}; true`)).trim()}`,
      );
      await shell(`am start -n ${PKG}/.MainActivity`);
      await sleep(6000);
      await reSignInIfShown("process death");
      out.push(`relaunch: ${(await texts()).slice(0, 100)}`);
      for (const o of out) kit.run.log(`  death ${o}`);
    });

    await probe("e2ee-signals", async () => {
      const me = await (await login(kit, "owner")).me();
      return `me fields: ${typeof me.body === "object" && me.body !== null ? Object.keys(me.body).join(",") : "none"}`;
    });

    await probe("logcat-secrets-count", async () => {
      const log = (await dumpLogcat()).toString("utf8");
      const user = kit.seed.users.owner;
      const hits = [user.password, user.apiToken].filter((s) => s.length >= 8 && log.includes(s)).length;
      return `logcat ${String(log.length)} chars; seeded credential values found: ${String(hits)} (count only); opentodo_session= shapes: ${String((log.match(/opentodo_session=[A-Za-z0-9._~-]{8,}/g) ?? []).length)}`;
    });
  });
});
