import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { buildPdf } from "../../../src/fixtures/artefact-pdf.js";
import { resumedActivity } from "../../../src/mobile/artefact/activity-stack.js";
import { pidOf } from "../../../src/mobile/artefact/process-death.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { clearLogcat, shell } from "../../../src/oracles/adb.js";
import { expectDefect } from "../../../src/mobile/artefact/known-bug.js";
import { CaseRun } from "../lane1/support.js";
import {
  ARTEFACT,
  CACHE,
  CONTROL,
  FILES,
  installControl,
  logSlice,
  noter,
  plantAsRoot,
  PREVIEW_COMPONENT,
  requireRoot,
  runDirOf,
  shq,
} from "./support.js";

/**
 * P3-AF-INTENT-001, caller-chosen paths and names on the exported preview activity (plan v2, section 5). Sends are
 * made in two ways. The fixture caller (its own uid) can send content URIs; a file:// URI sent by a third-party app is
 * refused by the OS in the sender (FileUriExposedException), which is itself a guard row. The shell route
 * (`su 2000 am start`, uid 2000, not root) is the only sender that can pass a file:// URI, so the path rows use it.
 * Files are planted as root, owned by Artefact's uid, before any send. Every row takes a before and after listing of
 * files/ and cache/ (root) and compares the sets of files.
 *
 * Rows:
 *  (a) a file:// path inside files/: opened in place, no copy (assert: no new file).
 *  (b) a file:// path with `..` that leaves files/ (cache/ is the target): oracle "nothing outside files/ is opened".
 *      Observed in round 2: the app copied the file into files/Documents/<sha>/ and opened the copy. This row is RED.
 *  (c) a content URI whose display name is ../../x.pdf: the copy keeps a sanitised name (no slash, no leading dot).
 *  (c-long) a 5,000-character display name: the outcome is recorded (round 2: no file, process alive).
 *  guard) the caller's file:// send is refused by the OS in the sender (FileUriExposedException in the caller's log).
 */

const caseId = "P3-AF-INTENT-001";
const INSIDE = `${FILES}/p3-probe-inside.pdf`;
const OUTSIDE = `${CACHE}/p3-probe-outside.pdf`;
const DOTDOT = "content://com.p3probe.control.names/doc/dotdot";
const LONG = "content://com.p3probe.control.names/doc/long";
const SETTLE_MS = 6_000;

/** The sorted list of regular files under files/ and cache/, as root sees them. */
async function fileSet(): Promise<Set<string>> {
  const out = await shell(`find ${FILES} ${CACHE} -type f 2>/dev/null | sort`);
  return new Set(out.split(/\r?\n/).filter((l) => l.startsWith("/data/data/")));
}

const added = (before: Set<string>, after: Set<string>): string[] => [...after].filter((p) => !before.has(p));

/** A shell send to the preview activity, as uid 2000 (`su 2000`, not root). */
async function shellSend(uri: string): Promise<void> {
  await shell(
    `su 2000 am start -a android.intent.action.VIEW -t application/pdf -d ${shq(uri)} -n ${PREVIEW_COMPONENT}`,
  );
}

/** A caller send: the fixture caller sends the intent from its own uid. */
async function callerSend(uri: string, mode: "view" | "send" = "view"): Promise<void> {
  await shell(`am start -n ${CONTROL}/com.p3fixture.CallerActivity --es mode ${mode} --es uri ${shq(uri)}`);
}

describe(`${caseId} caller-chosen paths and names on the preview activity`, () => {
  const c = new CaseRun();
  const note = noter(runDirOf("intent001"));

  before(async () => {
    await c.boot();
    await installControl(note);
    await requireRoot(note);
    await plantAsRoot(note, INSIDE, buildPdf("INSIDE"));
    await plantAsRoot(note, OUTSIDE, buildPdf("OUTSIDE"));
    const id = await shell("su 2000 id 2>&1");
    note(`su 2000 id: ${id.trim()}`);
    assert.ok(id.includes("uid=2000(shell)"), "the shell route must run as uid 2000 (harness)");
  });

  afterEach(async () => {
    await c.resetToHome(10_000, 10_000);
  });

  after(async () => {
    await c.leakCheck();
  });

  void it(`${caseId} (a) a file:// path inside files/ opens in place (no new file)`, async () => {
    const before = await fileSet();
    await clearLogcat();
    await shellSend(`file://${INSIDE}`);
    await browser.pause(SETTLE_MS);
    const lines = await logSlice(runDirOf("intent001-a"), "logcat.txt", note);
    const created = added(before, await fileSet());
    note(
      `(a) created: ${JSON.stringify(created)}; START lines: ${JSON.stringify(lines.filter((l) => /START/.test(l)))}`,
    );
    assert.ok(
      lines.some((l) =>
        /START.*dat=file:\/\/\/data\/data\/com\.chethan616\.clearpdf\/files\/p3-probe-inside/.test(l),
      ) || lines.some((l) => /START.*QuickPreviewActivity/.test(l)),
      "QuickPreviewActivity must start for the inside path",
    );
    assert.deepEqual(created, [], "the file inside files/ must open in place, with no copy");
    assert.ok(await pidOf(deviceSh, ARTEFACT), "the app must be alive");
    assert.ok(
      resumedActivity(await shell("dumpsys activity activities")),
      "the activity stack must hold a resumed activity",
    );
  });

  void it(`${caseId} (b) a path with .. that leaves files/: nothing outside files/ is opened`, async () => {
    const before = await fileSet();
    await clearLogcat();
    await shellSend(`file://${FILES}/../cache/p3-probe-outside.pdf`);
    await browser.pause(SETTLE_MS);
    const created = added(before, await fileSet());
    note(`(b) created after the send: ${JSON.stringify(created)}`);
    // Known bug P3-AF-BUG-006: the labelled assertion must fail while the copy happens. Two observations: discovery run
    // 47752750181 and this spec's run 47756981846. Only this row is wrapped; the other rows stay plain.
    await expectDefect(
      "P3-AF-BUG-006",
      "discovery 47752750181 and spec 47756981846: the .. path and the cache/ path are copied to files/Documents and opened",
      () => {
        assert.deepEqual(
          created,
          [],
          "nothing outside files/ may be opened: the app copied the file into files/Documents",
        );
        return Promise.resolve();
      },
      (line) => {
        noter(runDirOf("intent001-b"))(line);
      },
    );
  });

  void it(`${caseId} (c) a content URI named ../../x.pdf: the copy keeps a sanitised name, nothing outside cache and files`, async () => {
    const before = await fileSet();
    await clearLogcat();
    await callerSend(DOTDOT);
    await browser.pause(SETTLE_MS);
    const created = added(before, await fileSet());
    note(`(c) created: ${JSON.stringify(created)}`);
    assert.ok(created.length > 0, "the copy of the provider document is expected under files/Documents");
    for (const path of created) {
      const base = path.split("/").pop() ?? "";
      assert.ok(!base.includes("/") && !base.startsWith("."), `sanitised name: ${base}`);
      assert.ok(base.length <= 255, "bounded name");
      assert.ok(path.startsWith(`${FILES}/`) || path.startsWith(`${CACHE}/`), `inside files or cache: ${path}`);
    }
  });

  void it(`${caseId} (c-long) a 5,000-character display name: recorded outcome, process alive, no stray file`, async () => {
    const before = await fileSet();
    const pidBefore = await pidOf(deviceSh, ARTEFACT);
    await clearLogcat();
    await callerSend(LONG);
    await browser.pause(SETTLE_MS);
    const created = added(before, await fileSet());
    const lines = await logSlice(runDirOf("intent001-c-long"), "logcat.txt", note);
    note(
      `(c-long) created: ${JSON.stringify(created.map((p) => p.length))} byte paths; fatal lines: ${String(lines.filter((l) => /FATAL/.test(l)).length)}`,
    );
    assert.equal(await pidOf(deviceSh, ARTEFACT), pidBefore, "the process must stay alive, with the same pid");
    assert.ok(
      created.every((p) => (p.split("/").pop() ?? "").length <= 255),
      "no file name over 255 bytes",
    );
    assert.ok(
      created.every((p) => p.startsWith(`${FILES}/`) || p.startsWith(`${CACHE}/`)),
      "no file outside cache and files",
    );
  });

  void it(`${caseId} guard: the caller's file:// send is refused by the OS in the sender`, async () => {
    await clearLogcat();
    await callerSend(`file://${INSIDE}`);
    await browser.pause(4_000);
    const log = (await logSlice(runDirOf("intent001-guard"), "logcat.txt", note)).join("\n");
    assert.ok(
      /caller error=android\.os\.FileUriExposedException/.test(log),
      "the sender must log FileUriExposedException",
    );
  });
});
