// TEMPORARY discovery, removed before the PR is marked ready.
import { browser } from "@wdio/globals";
import { buildLinkPdf, type PlacedLink } from "../../../../src/fixtures/artefact-links.js";
import { placeBytes } from "../../../../src/mobile/artefact/files.js";
import { openThroughPicker, relaunchWithoutClearing } from "../../../../src/mobile/artefact/open.js";
import { nodeName, parseNodes, selectorFor, visibleNames } from "../../../../src/mobile/artefact/nodes.js";
import { largestInnerNode, parseBounds } from "../../../../src/mobile/artefact/probe-nodes.js";
import { pidOf } from "../../../../src/mobile/artefact/process-death.js";
import { sentinelName, sentinelPrefix } from "../../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../../src/mobile/artefact/sh.js";
import { VIEWER_PAGE_COUNT } from "../../../../src/mobile/artefact/screens.js";
import { viewerMarkerShown } from "../../../../src/mobile/artefact/viewer.js";
import { dumpLogcat, tap } from "../../../../src/oracles/adb.js";
import { CaseRun } from "../../lane1/support.js";
import { noter, pause, probeDir, saveShot, saveText } from "./support.js";

/**
 * TEMPORARY discovery (P3-AF-PDFACT-001, phase A): the link-annotation PDF is opened through the picker, and each link is
 * tapped at a point computed from the viewer page element's bounds and the annotation rect. This is a DEVIATION, logged as
 * one: the gesture is anchored to a found element, because the viewer exposes no node per link (to be recorded). Each
 * step keeps the page source, a screenshot and a logcat slice; a confirm dialog's labels are recorded and its Open
 * button is tapped only when this step's own dump shows exactly one matching node. Nothing here asserts product behaviour.
 */

const caseId = "P3-AF-PDFACT-DISC";
/** The MediaBox of src/fixtures/artefact-links.ts. */
const PAGE_W = 612;
const PAGE_H = 792;
const SCHEME = /^(https?|mailto|tel|file|content|javascript|smb):/i;

interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** Where a link's rect lands on the page element, scaling the page width to the element width (a stated assumption). */
function tapPoint(box: Box, rect: PlacedLink["rect"]): { x: number; y: number; inside: boolean } {
  const scale = (box.right - box.left) / PAGE_W;
  const x = box.left + ((rect[0] + rect[2]) / 2) * scale;
  const y = box.top + (PAGE_H - (rect[1] + rect[3]) / 2) * scale;
  return {
    x: Math.round(x),
    y: Math.round(y),
    inside: x >= box.left && x <= box.right && y >= box.top && y <= box.bottom,
  };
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
        note(`d1: viewer not back after the relaunch, reopening through the picker`);
        await c.resetToHome(10_000, 10_000);
        await openThroughPicker(browser, c.app, c.common, name);
        const outcome = await c.waitOutcome(shown, 12_000);
        note(`d1: viewer outcome ${outcome.kind}`);
        if (outcome.kind !== "viewer")
          throw new Error(`d1: the viewer did not show (outcome ${outcome.kind}) (harness)`);
        return browser.getPageSource();
      };

      const first = await reachViewer();
      saveText(dir, "viewer-source.xml", first);
      await saveShot(dir, "viewer.png", note);
      note(`d1: link-like nodes in the viewer source: ${JSON.stringify(linkNames(first))}`);

      for (const [index, link] of links.entries()) {
        const slug = `link-${String(index + 1).padStart(2, "0")}`;
        const before = await reachViewer();
        const size = await browser.getWindowSize();
        const page = largestInnerNode(before, size.width * size.height);
        const box = page === undefined ? undefined : parseBounds(page.bounds);
        if (page === undefined || box === undefined) throw new Error(`d1 ${slug}: no page element (harness)`);
        note(`${slug}: DEVIATION: tap anchored to the viewer page element ${page.bounds} and the annotation rect`);

        const point = tapPoint(box, link.rect);
        note(
          `${slug}: ${link.uri} rect ${link.rect.join(",")} tap at ${String(point.x)},${String(point.y)} inside: ${String(point.inside)}`,
        );
        if (!point.inside) {
          note(`${slug}: not tapped, the point is outside the page element`);
          continue;
        }

        await c.clearLogs();
        await tap(point.x, point.y);
        await pause(3000);
        const after = await browser.getPageSource();
        const pkg = await browser.getCurrentPackage();
        const alive = (await pidOf(deviceSh, c.app.appPackage)) !== undefined;
        saveText(dir, `${slug}-after-tap.xml`, after);
        await saveShot(dir, `${slug}-after-tap.png`, note);
        const log = (await dumpLogcat()).toString("utf8");
        saveText(dir, `${slug}-logcat.txt`, log.split("\n").slice(-400).join("\n"));
        const starts = log.split("\n").filter((l) => /ActivityTaskManager.*START/.test(l));
        note(`${slug}: foreground ${pkg}; app process alive ${String(alive)}; START lines ${String(starts.length)}`);
        for (const line of starts.filter((l) => /act=android\.intent\.action\.VIEW/.test(l)))
          note(`${slug}: START ${line.trim()}`);

        const known = new Set(visibleNames(before));
        const added = visibleNames(after).filter((n) => !known.has(n));
        note(`${slug}: labels new after the tap: ${JSON.stringify(added)}`);
        const buttons = parseNodes(after).filter(
          (n) => (n.clickable || /Button/.test(n.cls)) && added.includes(nodeName(n)),
        );
        note(`${slug}: button-like labels among them: ${JSON.stringify(buttons.map((n) => nodeName(n)))}`);

        if (added.length === 0) continue;
        // The confirm button: matched in THIS step's dump by exact name and clickable or Button class, and only if unique.
        const open = parseNodes(after).filter(
          (n) => n.pkg === c.app.appPackage && nodeName(n) === "Open" && (n.clickable || /Button/.test(n.cls)),
        );
        if (open.length !== 1) {
          note(`${slug}: confirm button: ${String(open.length)} matches in this step's dump, not tapped`);
          continue;
        }
        const node = open[0];
        const selector = node === undefined ? undefined : selectorFor(node);
        if (selector === undefined) throw new Error(`d1 ${slug}: no selector for the matched confirm node (harness)`);
        note(`${slug}: confirm button matched in this step's dump, selector ${selector}`);
        const target = (await browser.$$(selector))[0];
        if (target === undefined) throw new Error(`d1 ${slug}: the confirm node vanished before the click (harness)`);
        await target.click();
        await pause(3000);
        const confirmLog = (await dumpLogcat()).toString("utf8");
        saveText(dir, `${slug}-after-confirm-logcat.txt`, confirmLog.split("\n").slice(-400).join("\n"));
        for (const line of confirmLog
          .split("\n")
          .filter((l) => /ActivityTaskManager.*START.*act=android\.intent\.action\.VIEW/.test(l)))
          note(`${slug}: after confirm START ${line.trim()}`);
        saveText(dir, `${slug}-after-confirm.xml`, await browser.getPageSource());
        await saveShot(dir, `${slug}-after-confirm.png`, note);
        note(`${slug}: foreground after confirm ${await browser.getCurrentPackage()}`);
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
