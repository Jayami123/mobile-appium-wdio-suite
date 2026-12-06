// TEMPORARY discovery, removed before the PR is marked ready.
import { browser } from "@wdio/globals";
import { buildLinkPdf } from "../../../../src/fixtures/artefact-links.js";
import { placeBytes } from "../../../../src/mobile/artefact/files.js";
import { openThroughPicker, relaunchWithoutClearing } from "../../../../src/mobile/artefact/open.js";
import { expectedPageHeight, findPageRect, linkTapPoint } from "../../../../src/mobile/artefact/link-geometry.js";
import { clickableParentOfText, describeParent } from "../../../../src/mobile/artefact/name-pick.js";
import { nodeName, parseNodes, visibleNames } from "../../../../src/mobile/artefact/nodes.js";
import { parseBounds } from "../../../../src/mobile/artefact/probe-nodes.js";
import { pidOf } from "../../../../src/mobile/artefact/process-death.js";
import { sentinelName, sentinelPrefix } from "../../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../../src/mobile/artefact/sh.js";
import { VIEWER_PAGE_COUNT } from "../../../../src/mobile/artefact/screens.js";
import { viewerMarkerShown } from "../../../../src/mobile/artefact/viewer.js";
import { dumpLogcat, tap } from "../../../../src/oracles/adb.js";
import { CaseRun } from "../../lane1/support.js";
import { captureShot, noter, pause, probeDir, saveShot, saveText, tapBox } from "./support.js";

/**
 * TEMPORARY discovery (P3-AF-PDFACT-001, phase A): the link-annotation PDF is opened through the picker, and each link is
 * tapped at a point computed from the PAGE REGION MEASURED IN THE SCREENSHOT (findPageRect) and the annotation rect
 * (linkTapPoint). The viewer exposes no accessibility node for the page, so the gesture is anchored to a measured region,
 * not to an element: a DEVIATION, logged on every round. The chrome (header with the overflow button) is checked before
 * and after each tap; a round that starts with the chrome hidden reopens the viewer through the picker, so every round
 * starts from the same state. Each step keeps the page source, a screenshot and a logcat slice.
 *
 * Round 3: after a link tap whose dump shows the confirm dialog, the button is found as the clickable parent of its TextView
 * (clickableParentOfText, the smallest clickable node containing the exact-text TextView). Open is tapped for every dialog
 * link except https://example.test/a, which gets Cancel. tel: and mailto: have no dialog and are only recorded. Each tap is
 * a DEVIATION: anchored to the picked node's bounds. Nothing here asserts product behaviour.
 */

const caseId = "P3-AF-PDFACT-DISC";
const SCHEME = /^(https?|mailto|tel|file|content|javascript|smb):/i;
/** The header band ends at this y in screen pixels (the viewer's overflow button sits at 8 to 56). */
const HEADER_BOTTOM = 56;
/** The one dialog link dismissed with Cancel. Every other dialog link is confirmed with Open. */
const CANCEL_URI = "https://example.test/a";
/** Logcat lines recorded per step: every activity start, and any launch failure, crash or ANR. */
const EVENT_LINE = /ActivityTaskManager.*START|ActivityNotFoundException|No app|FATAL EXCEPTION|ANR in/;

type Action = "cancel" | "open" | "record-only";

/** What this round does after the link's tap, by the link's own URI. */
function actionFor(uri: string): Action {
  if (uri === CANCEL_URI) return "cancel";
  if (/^(mailto|tel):/i.test(uri)) return "record-only";
  return "open";
}

/** True when the dump shows the confirm dialog: its title and both buttons' TextViews, each exactly once. */
function dialogShown(xml: string): boolean {
  const count = (text: string): number =>
    parseNodes(xml).filter((n) => /TextView$/.test(n.cls) && n.text === text).length;
  return count("Open web page") === 1 && count("Cancel") === 1 && count("Open") === 1;
}

/**
 * True when the viewer's own chrome is drawn: a clickable "More options" in the header band. The home screen's copy of
 * the same button stays in the tree under the viewer at y 56 to 63, so the band test is what tells them apart.
 */
function viewerChromeShown(xml: string): boolean {
  return parseNodes(xml).some(
    (n) => nodeName(n) === "More options" && n.clickable && (parseBounds(n.bounds)?.top ?? Infinity) < HEADER_BOTTOM,
  );
}

/** Node names that look like links: the page source's only link exposure, if any. */
function linkNames(xml: string): string[] {
  const names = new Set<string>();
  for (const node of parseNodes(xml)) if (SCHEME.test(nodeName(node))) names.add(nodeName(node));
  return [...names];
}

describe(`${caseId} discovery: link taps (records only)`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);
  const title = (name: string): string => name.replace(/\.[^.]+$/, "");

  before(async () => {
    await c.boot();
  });

  afterEach(async () => {
    await c.resetToHome(10_000, 10_000);
  });

  after(async () => {
    await c.leakCheck();
  });

  void it("d1 links: each link of the fixture is tapped by its rect and every step is recorded", async () => {
    const dir = probeDir("disc-d1-links");
    const note = noter(dir);
    const name = sentinelName(prefix, "links.pdf");
    const shown = title(name);
    const { pdf, links } = buildLinkPdf();
    try {
      await c.clearLogs();
      const placed = await placeBytes(name, pdf, deviceSh, 10_000);
      if (!placed.listed) throw new Error(`d1: ${name} was not listed by MediaStore (harness)`);
      note(`d1: placed ${name}, ${String(pdf.length)} bytes, ${String(links.length)} links`);

      const openFresh = async (): Promise<string> => {
        note(`d1: opening the viewer fresh through the picker`);
        await c.resetToHome(10_000, 10_000);
        await openThroughPicker(browser, c.app, c.common, name);
        const outcome = await c.waitOutcome(shown, 12_000);
        note(`d1: viewer outcome ${outcome.kind}`);
        if (outcome.kind !== "viewer")
          throw new Error(`d1: the viewer did not show (outcome ${outcome.kind}) (harness)`);
        return browser.getPageSource();
      };

      const reachViewer = async (): Promise<string> => {
        const xml = await browser.getPageSource();
        if (
          (await browser.getCurrentPackage()) === c.app.appPackage &&
          viewerMarkerShown(xml, shown, VIEWER_PAGE_COUNT)
        )
          return xml;
        // Cheaper first: start the launcher activity again without a force-stop, then the picker route only if the viewer is gone.
        note(`d1: viewer not in the foreground, relaunching without clearing`);
        await relaunchWithoutClearing(browser, c.app, note, 15_000);
        const relaunched = await browser.getPageSource();
        if (viewerMarkerShown(relaunched, shown, VIEWER_PAGE_COUNT)) {
          note(`d1: viewer back after the relaunch`);
          return relaunched;
        }
        note(`d1: viewer not back after the relaunch`);
        return openFresh();
      };

      const first = await reachViewer();
      saveText(dir, "viewer-source.xml", first);
      await saveShot(dir, "viewer.png", note);
      note(`d1: link-like nodes in the viewer source: ${JSON.stringify(linkNames(first))}`);

      /** Foreground, process liveness, every START and launch-failure line, and the logcat slice, for one step. */
      const recordStep = async (stem: string, label: string): Promise<void> => {
        const pkg = await browser.getCurrentPackage();
        const alive = (await pidOf(deviceSh, c.app.appPackage)) !== undefined;
        note(`${label}: foreground ${pkg}; app process alive ${String(alive)}`);
        const log = (await dumpLogcat()).toString("utf8");
        saveText(dir, `${stem}-logcat.txt`, log.split("\n").slice(-400).join("\n"));
        const events = log.split("\n").filter((l) => EVENT_LINE.test(l));
        note(`${label}: logcat event lines ${String(events.length)}`);
        for (const line of events) note(`${label}: EVENT ${line.trim()}`);
      };

      for (const [index, link] of links.entries()) {
        const slug = `link-${String(index + 1).padStart(2, "0")}`;
        const action = actionFor(link.uri);
        note(`${slug}: ${link.uri} round action ${action}`);
        let before = await reachViewer();
        if (!viewerChromeShown(before)) {
          note(`${slug}: the chrome is hidden at the start of the round (an earlier tap toggled it); reopening fresh`);
          before = await openFresh();
        }
        const chromeBefore = viewerChromeShown(before);
        note(`${slug}: chrome before the tap: ${chromeBefore ? "shown" : "hidden"}`);
        saveText(dir, `${slug}-before-tap.xml`, before);

        const shot = await captureShot(dir, `${slug}-before-tap.png`, note);
        const page = shot === undefined ? undefined : findPageRect(shot);
        if (page === undefined) {
          note(`${slug}: the page region is not found in the screenshot; not tapped`);
          continue;
        }
        const expected = expectedPageHeight(page.width);
        note(
          `${slug}: DEVIATION: tap anchored to the page region measured in ${slug}-before-tap.png (method ${page.method}), not to an element`,
        );
        note(
          `${slug}: page rect left ${String(page.left)} top ${String(page.top)} width ${String(page.width)} height ${String(page.height)}; width*792/612 = ${expected.toFixed(1)}`,
        );
        if (Math.abs(page.height - expected) > 2) {
          note(`${slug}: the measured height disagrees with the full-width layout by more than 2 px; not tapped`);
          continue;
        }

        const point = linkTapPoint(page, link.rect);
        note(
          `${slug}: ${link.uri} rect ${link.rect.join(",")} tap at ${String(point.x)},${String(point.y)} inside: ${String(point.inside)}`,
        );
        if (!point.inside) {
          note(`${slug}: not tapped, the point is outside the measured page`);
          continue;
        }

        await c.clearLogs();
        await tap(point.x, point.y);
        await pause(3000);
        const after = await browser.getPageSource();
        const chromeAfter = viewerChromeShown(after);
        note(
          `${slug}: chrome after the tap: ${chromeAfter ? "shown" : "hidden"}; toggled by the tap: ${String(chromeBefore !== chromeAfter)}`,
        );
        saveText(dir, `${slug}-after-tap.xml`, after);
        await saveShot(dir, `${slug}-after-tap.png`, note);
        await recordStep(`${slug}-after-tap`, `${slug} after the tap`);

        const known = new Set(visibleNames(before));
        const added = visibleNames(after).filter((n) => !known.has(n));
        note(`${slug}: labels new after the tap: ${JSON.stringify(added)}`);

        if (action === "record-only") {
          note(`${slug}: ${link.uri} is record-only (no dialog step in this round)`);
          continue;
        }
        if (!dialogShown(after)) {
          note(`${slug}: no confirm dialog in the after-tap dump; nothing to press`);
          continue;
        }
        const label = action === "cancel" ? "Cancel" : "Open";
        const pick = clickableParentOfText(after, label);
        note(`${slug}: ${label} (exact TextView, then smallest clickable parent): ${describeParent(pick)}`);
        if (pick.kind !== "one") {
          note(`${slug}: ${label} not tapped`);
          continue;
        }
        const lower = label.toLowerCase();
        await c.clearLogs();
        await tapBox(pick.box, `${slug} ${label}`, note);
        await pause(3000);
        saveText(dir, `${slug}-after-${lower}.xml`, await browser.getPageSource());
        await saveShot(dir, `${slug}-after-${lower}.png`, note);
        await recordStep(`${slug}-after-${lower}`, `${slug} after ${label}`);
        note(`${slug} after ${label}: dialog still shown ${String(dialogShown(await browser.getPageSource()))}`);
      }

      note("d1: in-app link list: not run, no UI route to openLink is proven by any lane file (separate code path)");
    } catch (error) {
      await c.evidence("d1-links").catch(() => undefined);
      throw error;
    } finally {
      await c.cleanup(caseId, prefix);
    }
  });
});
