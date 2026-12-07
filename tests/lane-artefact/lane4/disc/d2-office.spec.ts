// TEMPORARY discovery, removed before the PR is marked ready.
import { browser } from "@wdio/globals";
import {
  controlDocx,
  officeHostileDocx,
  OFFICE_HOSTILE_KINDS,
} from "../../../../src/fixtures/artefact-office-hostile.js";
import { ZIP_HOSTILE_KINDS, zipHostileDocx } from "../../../../src/fixtures/artefact-zip-hostile.js";
import { placeBytes, removeFromDownloads } from "../../../../src/mobile/artefact/files.js";
import { openThroughPicker } from "../../../../src/mobile/artefact/open.js";
import { sentinelName, sentinelPrefix } from "../../../../src/mobile/artefact/sentinel.js";
import { clearLogcat } from "../../../../src/oracles/adb.js";
import { CaseRun } from "../../lane1/support.js";
import {
  ARTEFACT,
  CACHE,
  discDir,
  installControl,
  listing,
  logSlice,
  noter,
  pidNow,
  plantAsRoot,
  requireRoot,
  saveShot,
  saveText,
  totalPssKb,
} from "./support.js";
import {
  downloadsWith,
  headerOf,
  LABEL_EXPORT_PDF,
  openMoreOptions,
  pollNoTaps,
  SAVED_RE,
  tapExactText,
} from "./route.js";

/**
 * TEMPORARY discovery (P3-AF-XXE-001 and P3-AF-ZIP-001, round 1, second pass). Each hostile .docx, and the plain control, is
 * opened through the picker route. The viewer marker (or the error text) decides whether it opened at all. When it opened
 * as a viewer, the SAME route runs for every variant: More options (proven rule), the exact label "Export as PDF"
 * (strings.xml office_export_pdf, ViewerSheets.kt:121) from the same-step dump, then a bounded poll with no taps for the
 * "Saved as ... in Downloads" message (strings.xml msg_saved_downloads). The delivered file's name, size, `%PDF-` header and
 * the process state are recorded. A hostile file that is refused at open is recorded as refused and gets no export.
 * The XXE sentinel is planted in the app cache as root before the first open, and the page source is checked for its text.
 */

const caseId = "P3-AF-OFFICE-DISC";
const SENTINEL_TEXT = "P3SENTINEL7731";
const OPEN_LIMIT_MS = 20_000;
const EXPORT_LIMIT_MS = 30_000;
const POLL_STEP_MS = 500;

describe(`${caseId} discovery: office and zip containers, open and export (records only)`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);
  const sentinelPath = `${CACHE}/p3-probe-sentinel.txt`;

  before(async () => {
    await c.boot();
    await installControl(noter(discDir("disc-d2-install")));
    await requireRoot(noter(discDir("disc-d2-root")));
    await plantAsRoot(noter(discDir("disc-d2-sentinel")), sentinelPath, Buffer.from(`${SENTINEL_TEXT}\n`, "utf8"));
  });

  afterEach(async () => {
    await c.resetToHome(10_000, 10_000);
  });

  after(async () => {
    await c.leakCheck();
  });

  const variants: readonly { readonly slug: string; readonly bytes: () => Buffer }[] = [
    ...OFFICE_HOSTILE_KINDS.map((kind) => ({
      slug: `xml-${kind}`,
      bytes: () => officeHostileDocx(kind, sentinelPath),
    })),
    ...ZIP_HOSTILE_KINDS.map((kind) => ({ slug: `zip-${kind}`, bytes: () => zipHostileDocx(kind) })),
    { slug: "control-plain", bytes: () => controlDocx() },
  ];

  for (const variant of variants) {
    void it(`d2 ${variant.slug}: open, then Export as PDF through the same route, recorded`, async () => {
      const step = `disc-d2-${variant.slug}`;
      const dir = discDir(step);
      const note = noter(dir);
      const name = sentinelName(prefix, `${variant.slug}.docx`);
      const title = name.replace(/\.[^.]+$/, "");
      try {
        const placed = await placeBytes(name, variant.bytes(), undefined, 15_000);
        note(`placed ${name}: listed ${String(placed.listed)}`);
        if (!placed.listed) {
          note("STOP: not listed by MediaStore (labelled)");
          return;
        }
        await clearLogcat();
        await openThroughPicker(browser, c.app, c.common, name);
        const outcome = await c.waitOutcome(title, OPEN_LIMIT_MS);
        note(`open outcome: ${JSON.stringify(outcome)}`);
        const opened = await browser.getPageSource();
        saveText(dir, "open-page.xml", opened);
        await saveShot(dir, "open.png", note);
        note(`sentinel text in the page source: ${String(opened.includes(SENTINEL_TEXT))}`);
        if (outcome.kind !== "viewer") {
          note("REFUSED AT OPEN (no viewer marker): no export attempted");
          for (const line of await logSlice(dir, "open-logcat.txt", note)) note(`log: ${line}`);
          return;
        }
        if (!(await openMoreOptions(opened, note))) {
          note("STOP: More options is not one clickable node");
          return;
        }
        const menu = await browser.getPageSource();
        saveText(dir, "more-menu.xml", menu);
        if (!(await tapExactText(menu, LABEL_EXPORT_PDF, note))) {
          note(`STOP: "${LABEL_EXPORT_PDF}" is not one clickable parent`);
          return;
        }
        const started = Date.now();
        const done = await pollNoTaps((xml) => SAVED_RE.test(xml), EXPORT_LIMIT_MS, POLL_STEP_MS, note);
        note(
          `export poll: matched ${String(done.matched)}, died ${String(done.died)}, after ${String(Date.now() - started)} ms`,
        );
        saveText(dir, "export-page.xml", done.xml);
        await saveShot(dir, "export.png", note);
        note(`artefact pid ${String(await pidNow(ARTEFACT))}, meminfo TOTAL ${String(await totalPssKb(ARTEFACT))} kB`);
        for (const line of await logSlice(dir, "export-logcat.txt", note)) note(`log: ${line}`);
        const files = await downloadsWith(prefix);
        note(`Downloads with the run prefix: ${JSON.stringify(files)}`);
        for (const line of files) {
          const file = line.trim().split(/\s+/).pop() ?? "";
          if (file !== "") note(`header of ${file}: ${await headerOf(`/sdcard/Download/${file}`)}`);
          await removeFromDownloads(file).catch(() => undefined);
        }
        saveText(dir, "listing-after.txt", await listing());
      } finally {
        await removeFromDownloads(name).catch(() => undefined);
        await c.resetToHome(10_000, 10_000);
      }
    });
  }
});
