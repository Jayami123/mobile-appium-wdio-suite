import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { buildLinkPdf } from "../../../src/fixtures/artefact-links.js";
import { placeBytes } from "../../../src/mobile/artefact/files.js";
import { expectDefect } from "../../../src/mobile/artefact/known-bug.js";
import { classifyLogcat } from "../../../src/mobile/artefact/logcat.js";
import {
  allStartLines,
  dialogShown,
  fileExposureLines,
  policyFor,
  type LinkObservation,
  refusalFailures,
  type RefusalGrade,
  schemeOf,
  startLines,
  viewerChromeShown,
  type LinkPolicy,
} from "../../../src/mobile/artefact/link-policy.js";
import { openThroughPicker } from "../../../src/mobile/artefact/open.js";
import { expectedPageHeight, linkTapPoint } from "../../../src/mobile/artefact/link-geometry.js";
import { clickableParentOfText, describeParent } from "../../../src/mobile/artefact/name-pick.js";
import { sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { VIEWER_PAGE_COUNT } from "../../../src/mobile/artefact/screens.js";
import { viewerMarkerShown } from "../../../src/mobile/artefact/viewer.js";
import { dumpLogcat, shell, tap } from "../../../src/oracles/adb.js";
import { CaseRun } from "../lane1/support.js";
import { noter, pause, runDir, saveShot, saveText, settlePageShot, tapBox } from "./support.js";

/**
 * P3-AF-PDFACT-001: the link policy of the PDF viewer. One eight-link PDF (src/fixtures/artefact-links.ts), one row per
 * link. Each row opens the file through the picker from a clean home screen, measures the page region in the screenshot
 * (findPageRect, polled by settlePageShot until the transient title chip has faded), taps the link's rect (linkTapPoint)
 * and records: the confirm dialog, the START lines of the link's scheme, the crash lines. A dialog is answered with Cancel
 * (the https control) or Open (every defect row, decision 6 of the plan), by the clickable parent of its exact-text TextView (clickableParentOfText). Every tap is a DEVIATION in the notes.
 *
 * Oracle: the engine's policy (src/mobile/artefact/link-policy.ts): only https, http and mailto may be offered or started,
 * and a URI longer than 2048 characters is refused. Controls assert directly. The rows with a proven defect (rounds 2 and 3,
 * runs 47686809379 and 47688529077) wrap ONLY the labelled assertion in expectDefect: they pass as expected failures and
 * fail with DefectGone the day the bug is fixed. Foreign apps a link started are force-stopped after the row (harness
 * cleanup); com.android.permissioncontroller is not stopped. A row that crashes the app (file:) is reset by the next row.
 */

const caseId = "P3-AF-PDFACT-001";
const BUG = "P3-AF-BUG-004";
const BUG_EVIDENCE =
  "runs 47686809379 (round 2) and 47688529077 (round 3), Artefact v3.0.0-beta.11, API 34 emulator; finding P3-AF-BUG-004";
/** The wait after a tap before the page is read. The dialog and the START line both settle within it (rounds 2 and 3). */
const SETTLE_MS = 3_000;

interface Row {
  readonly slug: string;
  /** The index of the link in buildLinkPdf()'s order (src/fixtures/artefact-links.ts LINK_SPECS). */
  readonly index: number;
  /** A control is an allowed link that must behave; a defect row is a refused link whose defect is known. */
  readonly kind: "control" | "defect";
  /** The button of the confirm dialog that is pressed when it is offered. */
  readonly onDialog: "Cancel" | "Open";
  /** The rule the row grades, as the test title says it. */
  readonly rule: string;
  /** Which observations a defect row grades. */
  readonly grade: RefusalGrade;
  /** Packages a link may start, force-stopped after the row. */
  readonly foreign: readonly string[];
}

const ROWS: readonly Row[] = [
  {
    slug: "https-control",
    index: 0,
    kind: "control",
    onDialog: "Cancel",
    rule: "the dialog is shown, Cancel closes it, no START",
    grade: { offer: true, crash: false },
    foreign: [],
  },
  {
    slug: "mailto-control",
    index: 1,
    kind: "control",
    onDialog: "Open",
    rule: "an intent starts (graded on the scheme only)",
    grade: { offer: false, crash: false },
    foreign: [],
  },
  {
    slug: "tel",
    index: 2,
    kind: "defect",
    onDialog: "Open",
    rule: "no START may occur",
    grade: { offer: false, crash: false },
    foreign: ["com.android.dialer"],
  },
  {
    slug: "file",
    index: 3,
    kind: "defect",
    onDialog: "Open",
    rule: "no dialog, no START and no crash may occur",
    grade: { offer: true, crash: true },
    foreign: [],
  },
  {
    slug: "content",
    index: 4,
    kind: "defect",
    onDialog: "Open",
    rule: "no dialog and no START may occur",
    grade: { offer: true, crash: false },
    foreign: ["com.android.contacts"],
  },
  {
    slug: "javascript",
    index: 5,
    kind: "defect",
    onDialog: "Open",
    rule: "no dialog and no START may occur",
    grade: { offer: true, crash: false },
    foreign: [],
  },
  {
    slug: "smb",
    index: 6,
    kind: "defect",
    onDialog: "Open",
    rule: "no dialog and no START may occur",
    grade: { offer: true, crash: false },
    foreign: [],
  },
  {
    slug: "long-https",
    index: 7,
    kind: "defect",
    onDialog: "Open",
    rule: "refused: no dialog and no START may occur",
    grade: { offer: true, crash: false },
    foreign: ["org.chromium.webview_shell"],
  },
];

/** What one row saw. The verdict is taken from this, after the device work and its cleanup. */
interface RowResult {
  readonly observation: LinkObservation;
  readonly pressed: boolean;
  readonly dialogAfterPress: boolean;
  readonly policy: LinkPolicy;
}

describe(`${caseId} link taps: only https, http and mailto may be offered or started`, () => {
  const c = new CaseRun();
  // A short prefix (p3af-<run>-pdfact-<slug>) keeps the viewer's title chip narrow. The chip is only a transient
  // overlay; the page measurement waits for it to fade (settlePageShot), so this is a second line of defence.
  const prefix = sentinelPrefix(c.runId, "P3-AF-PDFACT");
  const { pdf, links } = buildLinkPdf();

  before(async () => {
    await c.boot();
  });

  afterEach(async () => {
    await c.resetToHome(10_000, 10_000);
  });

  after(async () => {
    await c.leakCheck();
  });

  /** One row: the file placed and opened through the picker, the link tapped, the dialog answered, the logcat read. */
  async function runRow(row: Row): Promise<RowResult> {
    const dir = runDir(`pdfact-${row.slug}`);
    const note = noter(dir);
    const link = links[row.index];
    if (link === undefined) throw new Error(`${row.slug}: no link at index ${String(row.index)} (harness)`);
    const policy = policyFor(link.uri);
    const scheme = schemeOf(link.uri) ?? "";
    note(
      `${row.slug}: ${link.uri} (scheme ${scheme}, ${String(link.uri.length)} characters); engine policy ${policy.allowed ? "allowed" : "refused"}: ${policy.reason}`,
    );
    if (policy.allowed !== (row.kind === "control"))
      throw new Error(`${row.slug}: the row's kind disagrees with the engine's policy (harness)`);

    const name = sentinelName(prefix, `${row.slug.replace(/-control$/, "")}.pdf`);
    const title = name.replace(/\.[^.]+$/, "");
    try {
      await c.clearLogs();
      const placed = await placeBytes(name, pdf, deviceSh, 10_000);
      if (!placed.listed) throw new Error(`${name} was not listed by MediaStore (harness)`);
      await openThroughPicker(browser, c.app, c.common, name);
      const outcome = await c.waitOutcome(title, 12_000);
      note(`${row.slug}: viewer outcome ${outcome.kind}`);
      if (outcome.kind !== "viewer") throw new Error(`the viewer did not show (outcome ${outcome.kind}) (harness)`);
      const viewer = await browser.getPageSource();
      saveText(dir, "viewer-source.xml", viewer);
      if (!viewerChromeShown(viewer)) throw new Error("the viewer chrome is not shown on a fresh open (harness)");
      note(
        `${row.slug}: viewer header matched ${String(viewerMarkerShown(viewer, title, VIEWER_PAGE_COUNT))} (recorded only)`,
      );

      // Waits (no tap) until the title chip has faded and the page measures at its full-width height (page-settle.ts).
      const { page, attempts } = await settlePageShot(dir, "before-tap.png", note);
      const expected = expectedPageHeight(page.width);
      note(
        `${row.slug}: page settled after ${String(attempts)} attempt(s): left ${String(page.left)} top ${String(page.top)} width ${String(page.width)} height ${String(page.height)}; width*792/612 = ${expected.toFixed(1)}`,
      );
      const point = linkTapPoint(page, link.rect);
      if (!point.inside) throw new Error("the link's tap point is outside the measured page (harness)");
      note(
        `${row.slug}: DEVIATION: tap anchored to the page region measured in before-tap.png (method ${page.method}), not to an element; rect ${link.rect.join(",")} at ${String(point.x)},${String(point.y)}`,
      );

      await c.clearLogs();
      await tap(point.x, point.y);
      await pause(SETTLE_MS);
      const afterTap = await browser.getPageSource();
      saveText(dir, "after-tap.xml", afterTap);
      await saveShot(dir, "after-tap.png", note);
      const offered = dialogShown(afterTap);
      note(`${row.slug}: confirm dialog after the tap: ${String(offered)}`);

      let pressed = false;
      if (offered) {
        const pick = clickableParentOfText(afterTap, row.onDialog);
        note(`${row.slug}: ${row.onDialog} (exact TextView, then clickable parent): ${describeParent(pick)}`);
        if (pick.kind !== "one") throw new Error(`${row.onDialog} is not a single clickable parent (harness)`);
        await tapBox(pick.box, `${row.slug} ${row.onDialog}`, note);
        pressed = true;
        await pause(SETTLE_MS);
      }
      const after = await browser.getPageSource();
      saveText(dir, "after-press.xml", after);
      await saveShot(dir, "after-press.png", note);
      const dialogAfterPress = dialogShown(after);

      const log = (await dumpLogcat()).toString("utf8");
      saveText(dir, "logcat.txt", log.split("\n").slice(-600).join("\n"));
      for (const line of allStartLines(log)) note(`${row.slug}: START ${line.trim()}`);
      for (const line of fileExposureLines(log)) note(`${row.slug}: EXPOSURE ${line.trim()}`);
      const verdict = classifyLogcat(log, c.app.appPackage);
      for (const line of verdict.lines) note(`${row.slug}: CRASH ${line}`);
      const observation: LinkObservation = {
        offered,
        starts: startLines(log, scheme),
        crashed: verdict.crash,
      };
      note(
        `${row.slug}: offered ${String(offered)}, pressed ${row.onDialog} ${String(pressed)}, dialog after the press ${String(dialogAfterPress)}, START lines for ${scheme} ${String(observation.starts.length)}, crash ${String(verdict.crash)}`,
      );
      return { observation, pressed, dialogAfterPress, policy };
    } catch (error) {
      await c.evidence(`pdfact-${row.slug}`).catch(() => undefined);
      throw error;
    } finally {
      for (const pkg of row.foreign) {
        await shell(`am force-stop ${pkg}`).catch(() => "");
        note(`${row.slug}: harness cleanup, am force-stop ${pkg}`);
      }
      await c.cleanup(caseId, prefix);
    }
  }

  const control = (slug: string): Row => {
    const row = ROWS.find((r) => r.slug === slug && r.kind === "control");
    if (row === undefined) throw new Error(`no control row ${slug} (harness)`);
    return row;
  };

  void it(`${caseId} https-control: the dialog is shown for https, Cancel closes it, no START`, async () => {
    const r = await runRow(control("https-control"));
    assert.equal(r.observation.offered, true, "the confirm dialog was not shown for https");
    assert.equal(r.pressed, true, "Cancel was not pressed");
    assert.equal(r.dialogAfterPress, false, "the confirm dialog is still shown after Cancel");
    assert.equal(r.observation.starts.length, 0, "an https START happened after Cancel");
  });

  void it(`${caseId} mailto-control: mailto is on the allow-list and starts an intent (START graded on the scheme)`, async () => {
    const r = await runRow(control("mailto-control"));
    assert.equal(r.policy.allowed, true, "mailto is not on the engine's allow-list");
    assert.ok(r.observation.starts.length > 0, "no mailto START line in the logcat window");
  });

  for (const row of ROWS.filter((r) => r.kind === "defect")) {
    void it(`${caseId} ${row.slug}: known bug ${BUG} (expected to fail while the bug exists): ${row.rule}`, async () => {
      const r = await runRow(row);
      await expectDefect(
        BUG,
        BUG_EVIDENCE,
        () => {
          const failures = refusalFailures(r.observation, row.grade);
          if (failures.length > 0) throw new Error(`${row.slug}: ${failures.join("; ")}`);
          return Promise.resolve();
        },
        c.log,
      );
    });
  }
});
