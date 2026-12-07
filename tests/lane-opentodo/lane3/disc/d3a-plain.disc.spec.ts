import { browser } from "@wdio/globals";
import { closeKit, login, openApp, openKit, sleep, withCase, type Kit } from "../../../../src/mobile/opentodo/kit.js";
import { OT } from "../../../../src/mobile/opentodo/screens.js";
import { OTX } from "../../../../src/mobile/opentodo/lane1-screens.js";
import { removeTasksTitled, sentinel } from "../../../../src/mobile/opentodo/sentinel.js";
import { waitReady } from "../../../../src/mobile/ready.js";
import { discLine, discStop } from "./support.js";
import { leveldbStat, plainSignOut, relaunchQuiet, scanAll } from "./leak-support.js";

/**
 * TEMPORARY discovery (remove before the PR is marked ready). OpenTodo lane 3, job p3-ot-l3-disc-b, probe d3a (LEAK-001,
 * exit A: plain sign out). The sign-out is the account menu's "Sign out" item (web/src/app/SidebarFooter.tsx:68), taken from
 * a same-step dump (exact text). Then: wait 60 s idle, force-stop, relaunch, wait 60 s, force-stop, and a raw-byte scan of every
 * WebView store the case asks for (Cache, CacheStorage and GPUCache and Cookies scanned and reported one by one), shared_prefs
 * and the whole data directory. The leveldb directory's sizes and mtimes are recorded before and after.
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

describe("DISC d3a LEAK-001: plain sign out", () => {
  it("plain sign out from the account menu, then the scan after a quiet relaunch", async () => {
    await withCase(kit, "P3-OT-LEAK-001", async (c) => {
      const title = sentinel(c.prefix, "plain");
      const owner = await login(kit, "owner");
      c.cleanup.add("remove the sentinel row", async () => {
        await removeTasksTitled(await login(kit, "owner"), title);
      });
      await owner.createTask({ title });
      await openApp(browser, kit, "owner");
      await waitReady(browser, async () => (await browser.$(OTX.task(title)).isDisplayed()) || undefined, {
        what: "sentinel row on the phone",
        timeoutMs: 120_000,
      });
      await leveldbStat(kit, "d3a-leveldb-before");
      if (!(await plainSignOut(kit, "d3a"))) {
        discStop(kit, "d3a plain sign out", "no exact Sign out MenuItem in the account menu dump");
        return;
      }
      await waitReady(browser, async () => (await browser.$(OT.email).isDisplayed()) || undefined, {
        what: "sign-in form after plain sign out",
        timeoutMs: 120_000,
      });
      discLine("d3a sign-in form shown", "true", kit.run.log);
      await sleep(60_000);
      await relaunchQuiet(60);
      await leveldbStat(kit, "d3a-leveldb-after");
      await scanAll(kit, title, "d3a");
    });
  });
});
