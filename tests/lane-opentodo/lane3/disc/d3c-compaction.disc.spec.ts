import { browser } from "@wdio/globals";
import { closeKit, login, openApp, openKit, sleep, withCase, type Kit } from "../../../../src/mobile/opentodo/kit.js";
import { OT, connectSteps, signInSteps } from "../../../../src/mobile/opentodo/screens.js";
import { OTX } from "../../../../src/mobile/opentodo/lane1-screens.js";
import { OT_PROXY_PORT } from "../../../../src/mobile/opentodo/fault-proxy.js";
import { removeTasksTitled, sentinel, sweepTasks } from "../../../../src/mobile/opentodo/sentinel.js";
import { smokeSeedFor } from "../../../../src/mobile/opentodo/seed.js";
import { waitReady } from "../../../../src/mobile/ready.js";
import { discDump, discLine, discStop } from "./support.js";
import { shell } from "../../../../src/oracles/adb.js";
import { PKG } from "../../lane2/helpers.js";
import { leveldbStat, plainSignOut, relaunchQuiet, scanAll } from "./leak-support.js";

/**
 * TEMPORARY discovery (remove before the PR is marked ready). OpenTodo lane 3, job p3-ot-l3-disc-i, probe d3c (LEAK-001,
 * compaction). The question: does 000003.log (which held the sentinel after sign out, run 47750564095) get compacted into
 * .ldb files, and does the sentinel survive?
 * Steps, one each, no retry loops: (1) plain sign out (same as d3a); (2) scan, leveldb listing; (3) 60 s idle, quiet relaunch,
 * scan; (4) 400 tasks with a 2000-character description, created through REST as the same user (counts of 201 and of other
 * answers, nothing retried); (5) sign in again (the lane's proven sign-in steps), 240 s bounded wait with no taps, quiet relaunch,
 * scan and leveldb listing. Every created task is swept in the cleanup.
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

describe("DISC d3c LEAK-001: compaction after a bulk sync", () => {
  it("sign out, idle, bulk tasks, sign in, sync, rescan the leveldb directory", async () => {
    await withCase(kit, "P3-OT-LEAK-001", async (c) => {
      const title = sentinel(c.prefix, "compact");
      const owner = await login(kit, "owner");
      c.cleanup.add("remove the sentinel row", async () => {
        await removeTasksTitled(await login(kit, "owner"), title);
      });
      c.cleanup.add("sweep the bulk rows", async () => {
        await sweepTasks(await login(kit, "owner"), kit.runId, "d3c");
      });
      await owner.createTask({ title });
      await openApp(browser, kit, "owner");
      await waitReady(browser, async () => (await browser.$(OTX.task(title)).isDisplayed()) || undefined, {
        what: "sentinel row on the phone",
        timeoutMs: 120_000,
      });
      if (!(await plainSignOut(kit, "d3c"))) {
        discStop(kit, "d3c plain sign out", "no exact Sign out MenuItem in the account menu dump");
        return;
      }
      await waitReady(browser, async () => (await browser.$(OT.email).isDisplayed()) || undefined, {
        what: "sign-in form after plain sign out",
        timeoutMs: 120_000,
      });
      await relaunchQuiet(30);
      await leveldbStat(kit, "d3c-leveldb-0");
      await scanAll(kit, title, "d3c-0");

      await sleep(60_000);
      await relaunchQuiet(30);
      await leveldbStat(kit, "d3c-leveldb-1");
      await scanAll(kit, title, "d3c-1");

      let created = 0;
      let other = 0;
      for (let i = 0; i < 400; i += 1) {
        const r = await owner.createTask({ title: `${c.prefix}-bulk-${String(i)}`, description: "x".repeat(2000) });
        if (r.status === 201) created += 1;
        else other += 1;
      }
      discLine("d3c bulk tasks", `created ${String(created)}, other answers ${String(other)}`, kit.run.log);

      const viaProxy = smokeSeedFor(kit.seed, "owner", `http://127.0.0.1:${String(OT_PROXY_PORT)}`);
      // relaunchQuiet ends with a force-stop, so the app is started again here and the screen shown is dumped and routed by
      // its content: the Inbox (signed in), the server screen, the sign-in form, or anything else (a labelled stop).
      await shell(`am start -n ${PKG}/.MainActivity 2>&1; true`);
      // Run 48103372590: the relaunch screen was a WebView with no text nodes (still loading). Wait up to 60 s for text nodes.
      const loadStart = Date.now();
      let loaded = await browser.getPageSource();
      while (!/text="[^"]+"/.test(loaded) && Date.now() - loadStart < 60_000) {
        await sleep(2000);
        loaded = await browser.getPageSource();
      }
      discLine("d3c relaunch screen has text nodes", String(/text="[^"]+"/.test(loaded)), kit.run.log);
      const shown = await discDump(browser, "d3c-after-relaunch");
      const screen = shown.includes('text="Inbox – OpenTodo"')
        ? "inbox"
        : shown.includes('text="Server address"')
          ? "server"
          : shown.includes('text="Email"')
            ? "sign-in"
            : "other";
      discLine("d3c screen after the relaunch", screen, kit.run.log);
      if (screen === "server") {
        for (const step of [
          ...connectSteps(browser, viaProxy, kit.common),
          ...signInSteps(browser, viaProxy, kit.common),
        ]) {
          await kit.run.step(browser, step);
        }
      } else if (screen === "sign-in") {
        for (const step of signInSteps(browser, viaProxy, kit.common)) {
          await kit.run.step(browser, step);
        }
      } else if (screen === "other") {
        discStop(
          kit,
          "d3c after the relaunch",
          "the screen shown is not the Inbox, the server screen or the sign-in form (see d3c-after-relaunch.xml)",
        );
        return;
      }
      await sleep(240_000);
      await relaunchQuiet(30);
      await leveldbStat(kit, "d3c-leveldb-2");
      await scanAll(kit, title, "d3c-2");
    });
  });
});
