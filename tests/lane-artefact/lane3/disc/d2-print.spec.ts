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
import { keyEvent, shell } from "../../../../src/oracles/adb.js";
import {
  clickableParentOfText,
  describeParent,
  describePick,
  pickNamedNode,
} from "../../../../src/mobile/artefact/name-pick.js";
import {
  actionPill,
  categoryTabs,
  clickableRecords,
  editFieldRecords,
  scrollableOver,
  toggleCandidates,
} from "../../../../src/mobile/artefact/tools-tabs.js";
import { CaseRun } from "../../lane1/support.js";
import { noter, pause, probeDir, saveShot, saveText, tapBox } from "./support.js";

/**
 * TEMPORARY discovery (P3-AF-LEAK-001, phase A, round 3). A plain PDF is opened through the picker; the adb-root cache
 * listing is taken before and after; the viewer's overflow menu is dumped; Print is tapped only when its exact text is in
 * that dump; the print screen is dumped and NOT driven; then the app is force-stopped and the cache is listed again. `out-*`
 * files are recorded by name, size and magic bytes, and never deleted.
 *
 * Round 3 then reopens the viewer (the force-stop ended the process), opens its menu, and scrolls the menu's scroll view
 * (the scrollable node that overlaps the Print row, read from the dump) until "Set password" is a single exact match or no
 * new names appear, at most four scrolls. It taps the clickable parent of "Set password" and dumps the screen it opens:
 * tabs, the editable fields, the visibility-toggle candidates and the action pill. Nothing is typed. Back returns to the
 * viewer, and the spec stops there.
 *
 * Every viewer "More options" is picked by bounds, never by "the first match": the viewer's button is the clickable one
 * whose top is above the header band's bottom (56). Any other count than one is recorded and not tapped (name-pick.ts).
 */

const caseId = "P3-AF-LEAK-DISC";
/** The header band's bottom edge in screen pixels (the viewer's overflow button is at y 8 to 56). */
const HEADER_BOTTOM = 56;
/** Most scrolls of the menu before the spec gives up on finding Set password. */
const MAX_SCROLLS = 4;
/** Android's KEYCODE_BACK. */
const KEYCODE_BACK = 4;

describe(`${caseId} discovery: print cache and set password (records only)`, () => {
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

  void it("d2 print: cache before and after a Print tap and a force-stop, then the menu scrolled to Set password", async () => {
    const dir = probeDir("disc-d2-print");
    const note = noter(dir);
    const listing = async (label: string): Promise<void> => {
      const out = await shell(`ls -la ${cache} 2>&1; echo "exit=$?"`);
      saveText(dir, `cache-${label}.txt`, out);
      note(`cache ${label}: ${out.trim().split("\n").at(-1) ?? ""}`);
    };
    const name = sentinelName(prefix, "print.pdf");
    const shown = name.replace(/\.[^.]+$/, "");

    /** Reaches the viewer through the picker from a clean home screen. The page source, or undefined when it did not show. */
    const openViewer = async (label: string): Promise<string | undefined> => {
      await c.resetToHome(10_000, 10_000);
      await openThroughPicker(browser, c.app, c.common, name);
      const outcome = await c.waitOutcome(shown, 12_000);
      note(`${label}: viewer outcome ${outcome.kind}`);
      return outcome.kind === "viewer" ? browser.getPageSource() : undefined;
    };

    /** Taps the viewer's own More options (picked by bounds) and returns the menu's page source, or undefined when not one match. */
    const openMenu = async (viewer: string, label: string): Promise<string | undefined> => {
      const more = pickNamedNode(viewer, "More options", { clickableOnly: true, band: { maxTop: HEADER_BOTTOM } });
      note(`${label}: viewer More options (clickable, top above ${String(HEADER_BOTTOM)}): ${describePick(more)}`);
      if (more.kind !== "one") return undefined;
      await tapBox(more.box, `${label} viewer More options`, note);
      await pause(1500);
      return browser.getPageSource();
    };

    try {
      await c.clearLogs();
      await listing("before");
      const placed = await placeBytes(name, buildPdf(), deviceSh, 10_000);
      if (!placed.listed) throw new Error(`d2: ${name} was not listed by MediaStore (harness)`);
      const viewer = await openViewer("d2 print");
      if (viewer === undefined) {
        note("d2: stopped, the viewer did not show; no Print tap");
      } else {
        saveText(dir, "viewer-source.xml", viewer);
        await saveShot(dir, "viewer.png", note);
        if (!viewerMarkerShown(viewer, shown, VIEWER_PAGE_COUNT)) note("d2: viewer marker not matched (recorded only)");
        const menu = await openMenu(viewer, "d2");
        if (menu === undefined) {
          note("d2: stopped, the viewer's More options is not a single match; no tap by guess");
        } else {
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

      // Set password: the force-stop ended the process, so the viewer is opened again before its menu is scrolled.
      const again = await openViewer("d2 set password");
      if (again === undefined) {
        note("d2 set password: stopped, the viewer did not show again");
      } else {
        saveText(dir, "setpw-viewer-source.xml", again);
        await saveShot(dir, "setpw-viewer.png", note);
        const start = await openMenu(again, "d2 set password");
        if (start === undefined) {
          note("d2 set password: stopped, More options is not a single match; no tap by guess");
        } else {
          saveText(dir, "setpw-menu-0-source.xml", start);
          await saveShot(dir, "setpw-menu-0.png", note);

          // The container: the scrollable node that overlaps the Print row (a row the first dump proves is in the menu).
          const anchor = clickableParentOfText(start, "Print");
          note(`d2 set password: scroll anchor, clickable parent of Print: ${describeParent(anchor)}`);
          const container = anchor.kind === "one" ? scrollableOver(start, anchor.box) : undefined;
          if (container === undefined) {
            note("d2 set password: no scrollable node overlaps the Print row; the menu is not scrolled");
          } else {
            note(
              `d2 set password: scroll container [${String(container.left)},${String(container.top)}][${String(container.right)},${String(container.bottom)}] (the scrollable node overlapping the Print row)`,
            );
          }

          const seen = new Set(visibleNames(start));
          let xml = start;
          let pick = pickNamedNode(xml, "Set password");
          note(`d2 set password: before any scroll, Set password: ${describePick(pick)}`);
          for (let step = 1; pick.kind === "none" && step <= MAX_SCROLLS && container !== undefined; step += 1) {
            note(
              `d2 set password: DEVIATION: scroll the menu container down (swipe 0.75 of its height), step ${String(step)}`,
            );
            await browser.execute("mobile: scrollGesture", {
              left: container.left,
              top: container.top,
              width: container.right - container.left,
              height: container.bottom - container.top,
              direction: "down",
              percent: 0.75,
            });
            await pause(1_000);
            xml = await browser.getPageSource();
            saveText(dir, `setpw-menu-scroll-${String(step)}-source.xml`, xml);
            await saveShot(dir, `setpw-menu-scroll-${String(step)}.png`, note);
            const fresh = visibleNames(xml).filter((n) => !seen.has(n));
            for (const n of fresh) seen.add(n);
            note(`d2 set password: new names after scroll ${String(step)}: ${JSON.stringify(fresh)}`);
            pick = pickNamedNode(xml, "Set password");
            note(`d2 set password: Set password after scroll ${String(step)}: ${describePick(pick)}`);
            if (pick.kind === "none" && fresh.length === 0) {
              note("d2 set password: no new names and no Set password; stopping the scrolls");
              break;
            }
          }

          if (pick.kind !== "one") {
            note("d2 set password: Set password is not a single match in the last dump; not tapped");
          } else {
            const row = clickableParentOfText(xml, "Set password");
            note(`d2 set password: Set password row (clickable parent of the exact text): ${describeParent(row)}`);
            if (row.kind !== "one") {
              note("d2 set password: the row has no single clickable parent; not tapped");
            } else {
              await tapBox(row.box, "d2 Set password row", note);
              await pause(2_000);
              const screen = await browser.getPageSource();
              saveText(dir, "set-password-screen-source.xml", screen);
              await saveShot(dir, "set-password-screen.png", note);
              note(
                `d2 set password: screen package ${await browser.getCurrentPackage()}, names ${JSON.stringify(visibleNames(screen))} (nothing typed)`,
              );
              const tabs = categoryTabs(screen, undefined);
              note(
                `d2 set password: tab candidates (the first row of at least two single-word labels, no title): ${JSON.stringify(tabs.map((t) => nodeName(t)))}`,
              );
              const fields = editFieldRecords(screen);
              note(`d2 set password: editable fields: ${String(fields.length)}`);
              for (const [i, f] of fields.entries())
                note(
                  `d2 set password: field ${String(i + 1)}: class ${f.cls}, text ${JSON.stringify(f.text)}, content-desc ${JSON.stringify(f.desc)}, hint ${f.hint === undefined ? "(no hint attribute in the dump)" : JSON.stringify(f.hint)}, password ${String(f.password)}, enabled ${String(f.enabled)}, bounds ${f.bounds}`,
                );
              for (const c2 of clickableRecords(screen))
                note(
                  `d2 set password: clickable ${JSON.stringify(c2.name)}, class ${c2.cls}, enabled ${String(c2.enabled)}, bounds ${c2.bounds}`,
                );
              const toggles = toggleCandidates(screen);
              note(
                `d2 set password: visibility toggle candidates (clickable, overlapping a field; not tapped): ${JSON.stringify(toggles.map((t) => t.name))}`,
              );
              const pill = actionPill(screen);
              note(
                pill === undefined
                  ? "d2 set password: action pill: no candidate (no named clickable below the lowest field)"
                  : `d2 set password: action pill candidate (heuristic: first named clickable below the lowest field): text ${JSON.stringify(pill.name)}, enabled ${String(pill.enabled)}, bounds ${pill.bounds}`,
              );

              await keyEvent(KEYCODE_BACK);
              await pause(2_000);
              const back = await browser.getPageSource();
              saveText(dir, "back-to-viewer-source.xml", back);
              await saveShot(dir, "back-to-viewer.png", note);
              note(
                `d2 set password: after Back, package ${await browser.getCurrentPackage()}, viewer marker ${String(viewerMarkerShown(back, shown, VIEWER_PAGE_COUNT))} (then stopped)`,
              );
            }
          }
        }
      }
    } catch (error) {
      await c.evidence("d2-print").catch(() => undefined);
      throw error;
    } finally {
      await c.cleanup(caseId, prefix);
    }
  });
});
