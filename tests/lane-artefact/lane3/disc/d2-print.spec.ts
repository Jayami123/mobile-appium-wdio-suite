// TEMPORARY discovery, removed before the PR is marked ready.
import { browser } from "@wdio/globals";
import { buildPdf } from "../../../../src/fixtures/artefact-pdf.js";
import { placeBytes } from "../../../../src/mobile/artefact/files.js";
import { openThroughPicker } from "../../../../src/mobile/artefact/open.js";
import { nodeName, parseNodes, visibleNames } from "../../../../src/mobile/artefact/nodes.js";
import { sentinelName, sentinelPrefix } from "../../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../../src/mobile/artefact/sh.js";
import { VIEWER_PAGE_COUNT } from "../../../../src/mobile/artefact/screens.js";
import { viewerMarkerShown } from "../../../../src/mobile/artefact/viewer.js";
import { shell } from "../../../../src/oracles/adb.js";
import { describePick, pickNamedNode } from "../../../../src/mobile/artefact/name-pick.js";
import { categoryTabs, largestScrollable, securityNames } from "../../../../src/mobile/artefact/tools-tabs.js";
import { CaseRun } from "../../lane1/support.js";
import { noter, pause, probeDir, saveShot, saveText, tapBox } from "./support.js";

/**
 * TEMPORARY discovery (P3-AF-LEAK-001, phase A). A plain PDF is opened through the picker; the adb-root cache listing is
 * taken before and after; the viewer's overflow menu is dumped; Print is tapped only when its exact text is in that dump
 * (the text is proven by the lane 1 viewer menus); the print screen is dumped and NOT driven; then the app is force-stopped
 * and the cache is listed again. `out-*` files are recorded by name, size and magic bytes, and never deleted. The Tools
 * screen is dumped to locate Set password, which is recorded and not driven.
 *
 * A name that exists on both the home screen and the viewer ("More options") is picked by bounds, never by "the first
 * match": the viewer's button is the clickable one whose top is above the header band's bottom (56), the home copy is
 * the one at or below it. Any other count than one is recorded and not tapped (name-pick.ts).
 */

const caseId = "P3-AF-LEAK-DISC";
/** The header band's bottom edge in screen pixels (the viewer's overflow button is at y 8 to 56). */
const HEADER_BOTTOM = 56;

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
        const viewerMore = pickNamedNode(viewer, "More options", {
          clickableOnly: true,
          band: { maxTop: HEADER_BOTTOM },
        });
        note(`d2: viewer More options (clickable, top above ${String(HEADER_BOTTOM)}): ${describePick(viewerMore)}`);
        if (viewerMore.kind !== "one") {
          note("d2: stopped, the viewer's More options is not a single match; no tap by guess");
        } else {
          await tapBox(viewerMore.box, "d2 viewer More options", note);
          await pause(1500);
          const menu = await browser.getPageSource();
          saveText(dir, "menu-source.xml", menu);
          await saveShot(dir, "menu.png", note);
          const entries = visibleNames(menu);
          note(`d2: overflow menu names: ${JSON.stringify(entries)}`);
          const printPick = pickNamedNode(menu, "Print");
          note(`d2: Print in the menu dump (exact text): ${describePick(printPick)}`);
          if (printPick.kind !== "one") {
            note("d2: stopped, Print is not a single match in the overflow menu dump; no tap by guess");
          } else {
            await tapBox(printPick.box, "d2 Print", note);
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
      const homeXml = await browser.getPageSource();
      note(`d2: viewer marker on the home screen: ${String(viewerMarkerShown(homeXml, shown, VIEWER_PAGE_COUNT))}`);
      const homeMore = pickNamedNode(homeXml, "More options", { clickableOnly: true, band: { minTop: HEADER_BOTTOM } });
      note(`d2: home More options (clickable, top from ${String(HEADER_BOTTOM)}): ${describePick(homeMore)}`);
      if (homeMore.kind !== "one") {
        note("d2: stopped, the home More options is not a single match; no tap by guess");
      } else {
        await tapBox(homeMore.box, "d2 home More options", note);
      }
      await pause(1_500);
      const homeMenu = await browser.getPageSource();
      saveText(dir, "home-menu-source.xml", homeMenu);
      note(`d2: home menu names: ${JSON.stringify(visibleNames(homeMenu))}`);
      const toolsPick = pickNamedNode(homeMenu, "Tools");
      note(`d2: Tools in the home menu dump: ${describePick(toolsPick)}`);
      if (toolsPick.kind !== "one") {
        note("d2: Tools is not a single match in the home menu dump; not tapped");
      } else {
        await tapBox(toolsPick.box, "d2 Tools", note);
        await pause(1_500);
        const seen = new Set<string>();
        const dumpTools = async (label: string): Promise<string> => {
          const xml = await browser.getPageSource();
          const file = `tools-${label.replace(/[^A-Za-z0-9]+/g, "-")}`;
          saveText(dir, `${file}-source.xml`, xml);
          await saveShot(dir, `${file}.png`, note);
          const names = visibleNames(xml);
          for (const n of names) seen.add(n);
          note(`d2: ${file} names: ${JSON.stringify(names)}`);
          return xml;
        };
        const start = await dumpTools("start");
        const tabs = categoryTabs(start, "Tools");
        note(
          `d2: category tabs (single-word labels on the row under Tools): ${JSON.stringify(tabs.map((t) => nodeName(t)))}`,
        );
        for (const tab of tabs) {
          const label = nodeName(tab);
          let current = await browser.getPageSource();
          let pick = pickNamedNode(current, label);
          // The tab row can scroll off the top after a scroll: bring it back, at most three swipes up.
          for (let up = 1; pick.kind === "none" && up <= 3; up += 1) {
            const box = largestScrollable(current);
            if (box === undefined) break;
            note(`d2: tab ${label} not on screen; DEVIATION: swipe up the scroll container, step ${String(up)}`);
            await browser.execute("mobile: scrollGesture", {
              left: box.left,
              top: box.top,
              width: box.right - box.left,
              height: box.bottom - box.top,
              direction: "up",
              percent: 0.75,
            });
            await pause(800);
            current = await browser.getPageSource();
            pick = pickNamedNode(current, label);
          }
          note(`d2: tab ${label}: ${describePick(pick)}`);
          if (pick.kind !== "one") continue;
          await tapBox(pick.box, `d2 tab ${label}`, note);
          await pause(1_500);
          let view = await dumpTools(`tab-${label}`);
          const box = largestScrollable(view);
          if (box === undefined) {
            note(`d2: tab ${label}: no scrollable container in the dump, no scroll`);
            continue;
          }
          for (let step = 1; step <= 3; step += 1) {
            const before = new Set(visibleNames(view));
            note(
              `d2: tab ${label}: DEVIATION: scroll the largest scrollable container [${String(box.left)},${String(box.top)}][${String(box.right)},${String(box.bottom)}] down, step ${String(step)}`,
            );
            await browser.execute("mobile: scrollGesture", {
              left: box.left,
              top: box.top,
              width: box.right - box.left,
              height: box.bottom - box.top,
              direction: "down",
              percent: 0.75,
            });
            await pause(1_000);
            view = await dumpTools(`tab-${label}-scroll-${String(step)}`);
            const fresh = visibleNames(view).filter((n) => !before.has(n));
            note(`d2: tab ${label}: new names after scroll ${String(step)}: ${JSON.stringify(fresh)}`);
            if (fresh.length === 0) break;
          }
        }
        const every = [...seen];
        note(`d2: every Tools name seen: ${JSON.stringify(every)}`);
        note(
          `d2: names matching password, protect, lock or encrypt: ${JSON.stringify(securityNames(every))} (not driven)`,
        );
      }
    } catch (error) {
      await c.evidence("d2-print").catch(() => undefined);
      throw error;
    } finally {
      await c.cleanup(caseId, prefix);
    }
  });
});
