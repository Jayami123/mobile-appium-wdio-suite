import { strict as assert } from "node:assert";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { findActivities, resumedActivity, sameClass } from "../../../src/mobile/artefact/activity-stack.js";
import { buildPdf } from "../../../src/fixtures/artefact-pdf.js";
import { placeBytes } from "../../../src/mobile/artefact/files.js";
import { byText } from "../../../src/mobile/artefact/nodes.js";
import { waitForeground } from "../../../src/mobile/artefact/open.js";
import { sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { shell } from "../../../src/oracles/adb.js";
import { namesNow, tapByName } from "../lane1/edit-support.js";
import { CaseRun } from "../lane1/support.js";

/**
 * P3-AF-RACE-002: Quick Preview opened from another app (the caller), Expand to the full viewer, then Back and Recents sequences. Plan oracle: the activity stack (dumpsys), the
 * caller restored, no crash. The caller is DocumentsUI ("Files"); the route was found in lane 2 discovery h3b (run 47637318033): launch it on Download with a VIEW of
 * `content://com.android.externalstorage.documents/document/primary%3ADownload` (type `vnd.android.document/directory`); long-press the file (a W3C gesture on the found element,
 * a deviation: there is no element-API long press); `More options`; `Open with`; the chooser (`com.android.intentresolver`) lists `Artefact`; the card appears with `More options`,
 * `Close`, `Open in Artefact` and `Open`. Observed stack (`h3b-stack-*.txt`): `QuickPreviewActivity` (Hist #1) sits in the SAME task as `FilesActivity` (Hist #0, task 11), as
 * docs/quick-preview.md says; after `Open` (Expand) `MainActivity` of the app's own task is resumed; after Back the caller's `FilesActivity` is resumed again.
 * Four sequences, one test each: Back; Expand then Back; Close; Home, Recents, back to the caller (an OBSERVATION: where it lands is logged, only "no crash" and "the caller or the
 * preview is on top" are asserted). The shell route to Quick Preview is refused (lane 1 F5), which is why a real caller is used.
 *
 * Timing (runs 47658894454, attempts 1 and 2; both are waits that were missing, not product behaviour): after Close the caller was resumed and the screen showed DocumentsUI, the preview's
 * window had been removed 70 ms after the CLOSE transition, yet the one-shot stack check still listed `QuickPreviewActivity` (finishing). It now waits up to 8 s for the preview to leave the
 * stack and still fails if it stays. In the Recents sequence the Recents key came right after Home, and the screen was the launcher home (`com.android.launcher3`), not Recents: it now waits
 * for the launcher to be the resumed activity first. The stack is saved to the run folder when a sequence fails (`stack-race-002-<tag>.txt`).
 *
 * Wait limits per test (seconds): Files foreground 12, the file 8, More options 6, Open with 6, chooser 8, Artefact 6, app foreground 8, the card 6 = 60, plus the sequence step: Back 8 (caller) + 8 (preview gone) = 16;
 * Expand 6 (Open) + 10 (viewer) + 8 + 8 = 32; Close 6 + 8 + 8 = 22; Recents 6 (preview left) + 8 (launcher) + 8 (Files) + 8 (top) = 30. Longest case 92, under 120.
 * Per suite: boot 150 + 4 x 60 + (16 + 32 + 22 + 30) = 490, under 720.
 */
const caseId = "P3-AF-RACE-002";
const FILES = "com.android.documentsui";
const LAUNCHER = "com.android.launcher3"; // the screen of the failed Recents sequence, run 47658894454 attempt 1 (fail-race-002-recents.xml)
const DOWNLOAD =
  "am start -a android.intent.action.VIEW -d content://com.android.externalstorage.documents/document/primary%3ADownload -t vnd.android.document/directory";

describe(`${caseId} Quick Preview from a caller: Expand, Back and Recents`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);

  before(async () => {
    await c.boot();
  });

  afterEach(async () => {
    await shell(`am force-stop ${FILES}`);
    await shell(`am force-stop ${c.app.appPackage}`);
  });

  after(async () => {
    await c.leakCheck();
  });

  const stack = async (): Promise<string> => shell("dumpsys activity activities");

  /** DocumentsUI as the caller, the file chosen, `Open with`, `Artefact`: the preview card on top. */
  async function openPreview(name: string): Promise<void> {
    await shell("input keyevent 3");
    await shell(DOWNLOAD);
    await waitForeground(browser, FILES, "DocumentsUI in the foreground", 12_000);
    const file = await waitReady(
      browser,
      async () => {
        const found = await browser.$$(byText(name));
        return found[0] ?? false;
      },
      { what: `${name} listed in DocumentsUI`, timeoutMs: 8_000 },
    );
    c.log("deviation: a W3C long press on the file element (no element-API long press)");
    await browser.execute("mobile: longClickGesture", { elementId: file.elementId });
    await tapByName("More options", 6_000);
    await tapByName("Open with", 6_000);
    await waitForeground(browser, "com.android.intentresolver", "the chooser", 8_000);
    await tapByName("Artefact", 6_000);
    await waitForeground(browser, c.app.appPackage, "the app (Quick Preview) in the foreground", 8_000);
    await waitReady(browser, async () => (await namesNow()).includes("Close") || undefined, {
      what: "the preview card",
      timeoutMs: 6_000,
    });
  }

  /** The preview is on top, in the caller's task. */
  async function assertPreviewOnTop(): Promise<void> {
    const dump = await stack();
    const top = resumedActivity(dump);
    assert.ok(
      sameClass(top, "QuickPreviewActivity"),
      `the resumed activity is not Quick Preview: ${JSON.stringify(top)}`,
    );
    const files = findActivities(dump, "FilesActivity");
    assert.ok(files.length > 0, "the caller's FilesActivity is not in the stack");
    assert.equal(top?.task, files[0]?.task, "Quick Preview is not in the caller's task");
  }

  async function assertCallerRestored(what: string): Promise<void> {
    await waitReady(browser, async () => sameClass(resumedActivity(await stack()), "FilesActivity") || undefined, {
      what: `the caller resumed after ${what}`,
      timeoutMs: 8_000,
    });
    // The preview can still be listed for a moment while it finishes: wait for it to leave, and fail if it stays.
    await waitReady(
      browser,
      async () => findActivities(await stack(), "QuickPreviewActivity").length === 0 || undefined,
      {
        what: `Quick Preview out of the stack after ${what}`,
        timeoutMs: 8_000,
      },
    );
  }

  /** The stack at the moment of a failure, for the run folder. Best effort: it never changes the verdict. */
  async function saveStack(tag: string): Promise<void> {
    try {
      writeFileSync(
        join(process.cwd(), "artifacts", "artefact", "run", `stack-race-002-${tag}.txt`),
        await stack(),
        "utf8",
      );
    } catch {
      c.log(`stack ${tag}: not available`);
    }
  }

  const sequence = async (tag: string, run: () => Promise<void>): Promise<void> => {
    const name = sentinelName(prefix, `${tag}.pdf`);
    try {
      await c.clearLogs();
      await placeBytes(name, buildPdf(), deviceSh, 10_000);
      await openPreview(name);
      await assertPreviewOnTop();
      await run();
      await c.assertHealthy(`race-002-${tag}`);
    } catch (error) {
      await saveStack(tag);
      await c.evidence(`race-002-${tag}`).catch(() => undefined);
      throw error;
    } finally {
      await c.cleanup(caseId, prefix);
    }
  };

  it(`${caseId} Back closes the preview and the caller is restored`, async () => {
    await sequence("back", async () => {
      await browser.back();
      await assertCallerRestored("Back");
    });
  });

  it(`${caseId} Expand opens the full viewer in the app's own task, and Back returns to the caller`, async () => {
    await sequence("expand", async () => {
      const before = resumedActivity(await stack());
      await tapByName("Open", 6_000);
      await waitReady(browser, async () => sameClass(resumedActivity(await stack()), "MainActivity") || undefined, {
        what: "the full viewer (MainActivity) resumed",
        timeoutMs: 10_000,
      });
      const full = resumedActivity(await stack());
      assert.notEqual(full?.task, before?.task, "the full viewer is in the caller's task, not the app's own");
      await browser.back();
      await assertCallerRestored("Expand then Back");
    });
  });

  it(`${caseId} Close closes the preview and the caller is restored`, async () => {
    await sequence("close", async () => {
      await tapByName("Close", 6_000);
      await assertCallerRestored("Close");
    });
  });

  it(`${caseId} Home, Recents and back to the caller: no crash, and where it lands is recorded`, async () => {
    await sequence("recents", async () => {
      await shell("input keyevent 3");
      await waitReady(browser, async () => (await browser.getCurrentPackage()) !== c.app.appPackage || undefined, {
        what: "the preview left",
        timeoutMs: 6_000,
      });
      await waitReady(browser, async () => resumedActivity(await stack())?.pkg === LAUNCHER || undefined, {
        what: "the launcher resumed after Home",
        timeoutMs: 8_000,
      });
      await shell("input keyevent 187");
      await tapByName("Files", 8_000);
      const top = await waitReady(
        browser,
        async () => {
          const r = resumedActivity(await stack());
          return r !== undefined && (r.pkg === FILES || r.pkg === c.app.appPackage) ? r : false;
        },
        { what: "the caller or the preview back from Recents", timeoutMs: 8_000 },
      );
      c.log(
        `${caseId} OBSERVATION: after Home and Recents the resumed activity is ${top.pkg}/${top.cls} (task ${String(top.task)})`,
      );
    });
  });
});
