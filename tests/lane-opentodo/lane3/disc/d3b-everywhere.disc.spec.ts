import { browser } from "@wdio/globals";
import { closeKit, login, openApp, openKit, withCase, type Kit } from "../../../../src/mobile/opentodo/kit.js";
import { OT } from "../../../../src/mobile/opentodo/screens.js";
import { OTX } from "../../../../src/mobile/opentodo/lane1-screens.js";
import { removeTasksTitled, sentinel } from "../../../../src/mobile/opentodo/sentinel.js";
import { waitReady } from "../../../../src/mobile/ready.js";
import { discLine } from "./support.js";
import { leveldbStat, relaunchQuiet, scanAll } from "./leak-support.js";

/**
 * TEMPORARY discovery (remove before the PR is marked ready). OpenTodo lane 3, job p3-ot-l3-disc-h, probe d3b (LEAK-001,
 * exit B: sign out everywhere through REST, proven in lane 1 SESS-001; the answer was 204 in run 47750564095). Then the
 * sign-in form is awaited (bounded, 180 s), a quiet relaunch, and the raw-byte scan of every store. No tap on the phone.
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

describe("DISC d3b LEAK-001: sign out everywhere", () => {
  it("sign out everywhere through REST, then the scan after a quiet relaunch", async () => {
    await withCase(kit, "P3-OT-LEAK-001", async (c) => {
      const title = sentinel(c.prefix, "everywhere");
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
      await leveldbStat(kit, "d3b-leveldb-before");
      const fresh = await login(kit, "owner");
      const out = await fresh.signOutEverywhere();
      discLine("d3b sign out everywhere status", String(out.status), kit.run.log);
      await waitReady(browser, async () => (await browser.$(OT.email).isDisplayed()) || undefined, {
        what: "sign-in form after sign out everywhere (next contact)",
        timeoutMs: 180_000,
      }).catch(() => {
        discLine("d3b sign-in form", "not shown within 180 s; the scan runs anyway", kit.run.log);
      });
      await relaunchQuiet(60);
      await leveldbStat(kit, "d3b-leveldb-after");
      await scanAll(kit, title, "d3b");
    });
  });
});
