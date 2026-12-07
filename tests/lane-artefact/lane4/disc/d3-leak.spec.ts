// TEMPORARY discovery, removed before the PR is marked ready.
import { browser } from "@wdio/globals";
import { buildPermsPdf } from "../../../../src/fixtures/artefact-perms.js";
import { buildPdf } from "../../../../src/fixtures/artefact-pdf.js";
import { linkTapPoint } from "../../../../src/mobile/artefact/link-geometry.js";
import { placeBytes, removeFromDownloads } from "../../../../src/mobile/artefact/files.js";
import { openThroughPicker } from "../../../../src/mobile/artefact/open.js";
import { sentinelName, sentinelPrefix } from "../../../../src/mobile/artefact/sentinel.js";
import { clearLogcat, shell } from "../../../../src/oracles/adb.js";
import { CaseRun } from "../../lane1/support.js";
import { settlePageShot } from "../../lane3/support.js";
import { CONTROL, discDir, installControl, noter, saveShot, saveText } from "./support.js";
import { LABEL_COPY_TEXT, type Note, pollNoTaps, tapExactText } from "./route.js";

/**
 * TEMPORARY discovery (P3-AF-LEAK-002 part a, round 2). Two arms through the same route:
 *  - POSITIVE: the sentinel PDF (copy allowed). Expect the "Copy text" row after a long press on the sentinel word.
 *  - CONTROL: the same text with the copy bit cleared (src/fixtures/artefact-perms.ts, RC4 128, empty user password).
 *    The control passes only when the selection menu appears with its other rows and has NO "Copy text" row.
 * The page is measured from a screenshot (settlePageShot, the lane 3 rule, findPageRect); the word's rect is the PDF rect
 * [40, 380, 580, 444] (buildPdf: x 40, baseline 380, 64 pt). The long press is a DEVIATION (input swipe in place).
 * Press 1000 ms first; if no Copy row, ONE separate 1500 ms press is recorded. The page source is dumped after each press.
 */

const caseId = "P3-AF-LEAK-DISC";
const SENTINEL_TEXT = "P3SENTINEL9004";
const WORD_RECT: readonly [number, number, number, number] = [40, 380, 580, 444];
const MENU_LIMIT_MS = 8_000;
const MENU_STEP_MS = 500;

describe(`${caseId} discovery: copied PDF text, positive and control (records only)`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);

  before(async () => {
    await c.boot();
    await installControl(noter(discDir("disc-d3-install")));
  });

  afterEach(async () => {
    await c.resetToHome(10_000, 10_000);
  });

  after(async () => {
    await c.leakCheck();
  });

  /** One arm: place, open, measure, press, poll for the menu, and read the clip when a Copy row was tapped. */
  async function arm(label: string, bytes: Buffer, fileSuffix: string, note: Note, dir: string): Promise<void> {
    const name = sentinelName(prefix, fileSuffix);
    const title = name.replace(/\.[^.]+$/, "");
    try {
      const placed = await placeBytes(name, bytes, undefined, 15_000);
      note(`${label}: placed ${name}, listed ${String(placed.listed)}`);
      if (!placed.listed) {
        note(`${label}: STOP not listed (labelled)`);
        return;
      }
      await openThroughPicker(browser, c.app, c.common, name);
      const outcome = await c.waitOutcome(title, 20_000);
      note(`${label}: open outcome ${JSON.stringify(outcome)}`);
      if (outcome.kind !== "viewer") {
        note(`${label}: STOP the PDF did not open as a viewer`);
        return;
      }
      const settled = await settlePageShot(dir, `${label}-page.png`, note);
      const tap = linkTapPoint(settled.page, WORD_RECT);
      note(
        `${label}: page ${JSON.stringify(settled.page)} after ${String(settled.attempts)} screenshot(s); word tap ${JSON.stringify(tap)}`,
      );
      if (!tap.inside) {
        note(`${label}: STOP the word is outside the measured page`);
        return;
      }

      const press = async (ms: number, step: string): Promise<string> => {
        note(`${label}: ${step} DEVIATION: long press ${String(ms)} ms at ${String(tap.x)},${String(tap.y)}`);
        await shell(`input swipe ${String(tap.x)} ${String(tap.y)} ${String(tap.x)} ${String(tap.y)} ${String(ms)}`);
        const poll = await pollNoTaps((xml) => xml.includes(LABEL_COPY_TEXT), MENU_LIMIT_MS, MENU_STEP_MS, note);
        saveText(dir, `${label}-${step}-menu.xml`, poll.xml);
        await saveShot(dir, `${label}-${step}-menu.png`, note);
        note(
          `${label}: ${step} menu poll matched "${LABEL_COPY_TEXT}": ${String(poll.matched)} after ${String(poll.elapsedMs)} ms`,
        );
        return poll.xml;
      };

      let xml = await press(1000, "press-1000");
      if (!xml.includes(LABEL_COPY_TEXT)) {
        await c.resetToHome(3_000, 3_000).catch(() => undefined);
        await openThroughPicker(browser, c.app, c.common, name);
        await c.waitOutcome(title, 20_000);
        const again = await settlePageShot(dir, `${label}-reopen-page.png`, note);
        const tap2 = linkTapPoint(again.page, WORD_RECT);
        note(`${label}: reopened for the second duration, word tap ${JSON.stringify(tap2)}`);
        note(`${label}: press-1500 DEVIATION: long press 1500 ms at ${String(tap2.x)},${String(tap2.y)}`);
        await shell(`input swipe ${String(tap2.x)} ${String(tap2.y)} ${String(tap2.x)} ${String(tap2.y)} 1500`);
        const poll = await pollNoTaps((s) => s.includes(LABEL_COPY_TEXT), MENU_LIMIT_MS, MENU_STEP_MS, note);
        saveText(dir, `${label}-press-1500-menu.xml`, poll.xml);
        await saveShot(dir, `${label}-press-1500-menu.png`, note);
        note(`${label}: press-1500 menu poll matched "${LABEL_COPY_TEXT}": ${String(poll.matched)}`);
        xml = poll.xml;
      }
      note(
        `${label}: menu rows in the last dump: ${JSON.stringify(xml.match(/text="[^"]{1,40}"/g)?.slice(0, 20) ?? [])}`,
      );
      if (xml.includes(LABEL_COPY_TEXT)) {
        if (!(await tapExactText(xml, LABEL_COPY_TEXT, note))) {
          note(`${label}: STOP Copy text is not one clickable parent`);
          return;
        }
        await browser.pause(1500);
        await clearLogcat();
        await shell(`am start -n ${CONTROL}/com.p3fixture.ClipReaderActivity`);
        await browser.pause(4_000);
        const log = await shell("logcat -d -s P3FIX:I");
        saveText(dir, `${label}-clip-log.txt`, log);
        for (const line of log.split(/\r?\n/).filter((l) => /P3FIX/.test(l))) note(`${label}: clip ${line}`);
      } else {
        note(`${label}: NO "${LABEL_COPY_TEXT}" row after the presses; no clip read (labelled)`);
      }
      await saveShot(dir, `${label}-end.png`, note);
    } finally {
      await removeFromDownloads(name).catch(() => undefined);
      await c.resetToHome(10_000, 10_000);
    }
  }

  void it("d3 positive: the sentinel PDF (copy allowed), long press, Copy text, clip read", async () => {
    const dir = discDir("disc-d3-positive");
    await arm("positive", buildPdf(SENTINEL_TEXT), "copy-sentinel.pdf", noter(dir), dir);
  });

  void it("d3 control: the same text with copy disallowed (RC4 128, empty user password, copy bit cleared)", async () => {
    const dir = discDir("disc-d3-control");
    await arm("control", buildPermsPdf(SENTINEL_TEXT), "copy-disallowed.pdf", noter(dir), dir);
  });
});
