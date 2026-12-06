import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { buildPdf } from "../../../src/fixtures/artefact-pdf.js";
import { placeBytes } from "../../../src/mobile/artefact/files.js";
import { openThroughPicker, type PickerLimits } from "../../../src/mobile/artefact/open.js";
import { backupDisabled, packageFlags } from "../../../src/mobile/artefact/package-dump.js";
import { sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { shell } from "../../../src/oracles/adb.js";
import { namesNow, tapByName, tapPageCanvas } from "../lane1/edit-support.js";
import { CaseRun } from "../lane1/support.js";

/**
 * P3-AF-MASVS-002: data at rest. Plan oracle: after open, edit and close, scan private storage for leftover working copies; the file list and hashes; `allowBackup` off;
 * leftovers are recorded as a finding. Route (lane 2 discovery h1c, run 47637318033): open a PDF through the picker, `Edit PDF`, `Add text`, type, `Done`, `Back` (the
 * read-only dialog), `Discard`. Observed there: the working copy `files/Documents/<hash>/<name>` exists while the document is open and is GONE after Discard; what stays is
 * `cache/thumbs/<sha>.png` (a rendering of the document, 2,824 bytes), `files/recent.json` and `files/notes/notes.json`. The thumbnail is a leftover of the document's
 * appearance, kept for the Recent card (docs/findings/P3-AF-FIND-001-document-thumbnails-stay-in-cache.md), so it is recorded and not failed.
 * Assertions: `allowBackup` is off (`dumpsys package` flags carry no `ALLOW_BACKUP`); no working copy is left under `files/Documents`; neither the typed text nor the PDF's own
 * text is found as plaintext anywhere under the app's private storage after the close. The file list with sizes and digest prefixes is logged (names and hashes only).
 * NOT CHECKED: whether a copy survives the removal of the file from Recent: discovery found no route to remove a Recent entry (the long-press target was not found), so that
 * clause is reported, not tested.
 *
 * Wait limits (seconds): placing 10, picker route 34, Edit PDF 6, Add text 6, the field 6, Done 6, the toolbar 6, the dialog 6, Discard 6, home 6 = 92, reset 20 = 112.
 */
const LIMITS: PickerLimits = { create: 6_000, openFile: 6_000, picker: 8_000, recent: 6_000, back: 8_000 };
const caseId = "P3-AF-MASVS-002";
const TYPED = "p3afmasvstwotyped";

describe(`${caseId} data at rest after open, edit and close`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);
  const root = `/data/data/${c.app.appPackage}`;

  before(async () => {
    await c.boot();
  });

  afterEach(async () => {
    await c.resetToHome(10_000, 10_000);
  });

  after(async () => {
    await c.leakCheck();
  });

  const listing = async (): Promise<string[]> =>
    (
      await deviceSh(
        `find ${root} -type f -exec sh -c 'for f; do echo "$f $(stat -c %s "$f") $(sha256sum "$f" | cut -c1-16)"; done' sh {} + 2>/dev/null; echo`,
      )
    )
      .split("\n")
      .map((l) => l.trim().replace(`${root}/`, ""))
      .filter((l) => l !== "");

  it(`${caseId} backup is off, no working copy is left and no document text is stored in plaintext`, async () => {
    const name = sentinelName(prefix, "rest.pdf");
    try {
      await c.clearLogs();
      const dump = await shell(`dumpsys package ${c.app.appPackage}`);
      c.log(`${caseId}: package flags ${packageFlags(dump).join(" ")}`);
      assert.equal(
        backupDisabled(dump),
        true,
        "allowBackup is not off: the package flags carry ALLOW_BACKUP or none were read",
      );
      await placeBytes(name, buildPdf(), deviceSh, 10_000);
      await openThroughPicker(browser, c.app, c.common, name, LIMITS);
      await tapByName("Edit PDF", 6_000);
      await tapByName("Add text", 6_000);
      await tapPageCanvas(c.log);
      const field = await waitReady(
        browser,
        async () => {
          const fields = await browser.$$("android.widget.EditText");
          return fields.length === 1 ? fields[0] : false;
        },
        { what: "one edit field", timeoutMs: 6_000 },
      );
      await field.setValue(TYPED);
      c.log(`${caseId}: while open: ${(await listing()).join(" | ")}`);
      await tapByName("Done", 6_000);
      // Back during the Done transition is swallowed (run 47641853186: no dialog within 6 s, the viewer on screen): wait for the viewer toolbar first.
      await waitReady(
        browser,
        async () => {
          const names = await namesNow();
          return names.includes("Comment") && !names.includes("Done") ? true : false;
        },
        { what: "the viewer toolbar after Done", timeoutMs: 6_000 },
      );
      await browser.back();
      await waitReady(browser, async () => (await namesNow()).includes("Discard") || undefined, {
        what: "the read-only dialog",
        timeoutMs: 6_000,
      });
      await tapByName("Discard", 6_000);
      await waitReady(browser, async () => (await namesNow()).includes("Create") || undefined, {
        what: "home after Discard",
        timeoutMs: 6_000,
      });

      const after = await listing();
      c.log(`${caseId}: after close (${String(after.length)} files): ${after.join(" | ")}`);
      const copies = after.filter((l) => l.startsWith("files/Documents/"));
      assert.deepEqual(copies, [], `working copies are left after the close: ${copies.join(" | ")}`);
      for (const needle of [TYPED, "ARTEFACT SMOKE"]) {
        const hits = (await deviceSh(`grep -rl -a "${needle}" ${root} 2>/dev/null; echo`))
          .split("\n")
          .map((l) => l.trim())
          .filter((l) => l !== "");
        assert.deepEqual(hits, [], `the text "${needle}" is stored in plaintext in: ${hits.join(" | ")}`);
      }
      const leftovers = after.filter(
        (l) => l.startsWith("cache/thumbs/") || l === "files/recent.json" || l.startsWith("files/notes/"),
      );
      c.log(`${caseId}: LEFTOVERS recorded (finding P3-AF-FIND-001, not failed): ${leftovers.join(" | ") || "none"}`);
      c.log(
        `${caseId}: NOT CHECKED: whether a copy survives removal of the file from Recent (no route to remove a Recent entry was found in discovery)`,
      );
      await c.assertHealthy("masvs-002");
    } catch (error) {
      await c.evidence("masvs-002").catch(() => undefined);
      throw error;
    } finally {
      await c.cleanup(caseId, prefix);
    }
  });
});
