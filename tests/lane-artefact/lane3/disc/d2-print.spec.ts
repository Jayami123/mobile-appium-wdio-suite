// TEMPORARY discovery, removed before the PR is marked ready.
import { browser } from "@wdio/globals";
import { buildPdf } from "../../../../src/fixtures/artefact-pdf.js";
import { placeBytes } from "../../../../src/mobile/artefact/files.js";
import { openThroughPicker } from "../../../../src/mobile/artefact/open.js";
import { parseNodes, visibleNames } from "../../../../src/mobile/artefact/nodes.js";
import { sentinelName, sentinelPrefix } from "../../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../../src/mobile/artefact/sh.js";
import { VIEWER_PAGE_COUNT } from "../../../../src/mobile/artefact/screens.js";
import { viewerMarkerShown } from "../../../../src/mobile/artefact/viewer.js";
import { shell } from "../../../../src/oracles/adb.js";
import { tapByName } from "../../lane1/edit-support.js";
import { CaseRun } from "../../lane1/support.js";
import { noter, pause, probeDir, saveShot, saveText } from "./support.js";

/**
 * TEMPORARY discovery (P3-AF-LEAK-001, phase A). A plain PDF is opened through the picker; the adb-root cache listing is
 * taken before and after; the viewer's overflow menu is dumped; Print is tapped only when its exact text is in that dump
 * (the text is proven by the lane 1 viewer menus); the print screen is dumped and NOT driven; then the app is force-stopped
 * and the cache is listed again. `out-*` files are recorded by name, size and magic bytes, and never deleted. The Tools
 * screen is dumped to locate Set password, which is recorded and not driven.
 */

const caseId = "P3-AF-LEAK-DISC";

describe(`${caseId} discovery: print cache and tools (records only)`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);
  const cache = `/data/data/${c.app.appPackage}/cache`;

  before(async () => {
    await c.boot();
  });

  afterEach(async () => {
    await c.resetToHome(10_000, 10_000);
  });

  after(async () => {
    await c.leakCheck();
  });

  void it("d2 print: cache before and after a Print tap and a force-stop, the menus and the tools screen", async () => {
    const dir = probeDir("disc-d2-print");
    const note = noter(dir);
    const listing = async (label: string): Promise<void> => {
      const out = await shell(`ls -la ${cache} 2>&1; echo "exit=$?"`);
      saveText(dir, `cache-${label}.txt`, out);
      note(`cache ${label}: ${out.trim().split("\n").at(-1) ?? ""}`);
    };
    const name = sentinelName(prefix, "print.pdf");
    const shown = name.replace(/\.[^.]+$/, "");
    try {
      await c.clearLogs();
      await listing("before");
      const placed = await placeBytes(name, buildPdf(), deviceSh, 10_000);
      if (!placed.listed) throw new Error(`d2: ${name} was not listed by MediaStore (harness)`);
      await openThroughPicker(browser, c.app, c.common, name);
      const outcome = await c.waitOutcome(shown, 12_000);
      note(`d2: viewer outcome ${outcome.kind}`);
      if (outcome.kind !== "viewer") {
        note("d2: stopped, the viewer did not show; no Print tap");
      } else {
        const viewer = await browser.getPageSource();
        saveText(dir, "viewer-source.xml", viewer);
        await saveShot(dir, "viewer.png", note);
        if (!viewerMarkerShown(viewer, shown, VIEWER_PAGE_COUNT)) note("d2: viewer marker not matched (recorded only)");
        if (!visibleNames(viewer).includes("More options")) {
          note("d2: stopped, More options is not on the viewer; no Print tap");
        } else {
          await tapByName("More options", 6_000);
          await pause(1500);
          const menu = await browser.getPageSource();
          saveText(dir, "menu-source.xml", menu);
          await saveShot(dir, "menu.png", note);
          const entries = visibleNames(menu);
          note(`d2: overflow menu names: ${JSON.stringify(entries)}`);
          if (!entries.includes("Print")) {
            note("d2: stopped, Print is not in the overflow menu dump; no tap by guess");
          } else {
            await tapByName("Print", 6_000);
            note("d2: tapped Print by its exact text from the menu dump");
            await pause(4_000);
            const printed = await browser.getPageSource();
            saveText(dir, "print-screen-source.xml", printed);
            await saveShot(dir, "print-screen.png", note);
            note(
              `d2: print screen package ${await browser.getCurrentPackage()}, ${String(parseNodes(printed).length)} nodes, names ${JSON.stringify(visibleNames(printed))} (not driven)`,
            );
            saveText(
              dir,
              "print-window.txt",
              await shell("dumpsys window windows | grep -E 'mCurrentFocus|mFocusedApp'; echo done"),
            );
            await pause(2_000);
          }
        }
      }
      await listing("after-print");
      await shell(`am force-stop ${c.app.appPackage}`);
      note("d2: force-stop sent");
      await pause(2_000);
      await listing("after-force-stop");
      const outs = (await shell(`ls -1A ${cache} 2>/dev/null | grep '^out-' ; echo done`))
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => /^out-\d+\.[a-z]+$/.test(l));
      note(`d2: out-* files after force-stop: ${String(outs.length)} ${JSON.stringify(outs)}`);
      for (const file of outs) {
        const head = await shell(`head -c 5 '${cache}/${file}' | od -An -c; stat -c %s '${cache}/${file}'`);
        note(`d2: ${file} first bytes and size: ${head.trim().replace(/\s+/g, " ")}`);
      }

      // Tools and home: the overflow menu entry Tools is proven by the lane 2 evidence; Set password is only looked for.
      await c.resetToHome(10_000, 10_000);
      await tapByName("More options", 6_000);
      await pause(1_500);
      const homeMenu = await browser.getPageSource();
      saveText(dir, "home-menu-source.xml", homeMenu);
      note(`d2: home menu names: ${JSON.stringify(visibleNames(homeMenu))}`);
      if (visibleNames(homeMenu).includes("Tools")) {
        await tapByName("Tools", 6_000);
        await pause(1_500);
        const tools = await browser.getPageSource();
        saveText(dir, "tools-source.xml", tools);
        await saveShot(dir, "tools.png", note);
        const names = visibleNames(tools);
        note(`d2: tools names: ${JSON.stringify(names)}`);
        note(`d2: a name mentions password on Tools: ${String(names.some((n) => /password/i.test(n)))} (not driven)`);
      } else {
        note("d2: Tools is not in the home menu dump; not tapped");
      }
    } catch (error) {
      await c.evidence("d2-print").catch(() => undefined);
      throw error;
    } finally {
      await c.cleanup(caseId, prefix);
    }
  });
});
