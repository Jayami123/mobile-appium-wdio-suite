import { strict as assert } from "node:assert";
import { controlZipDocx, zipHostileDocx, ZIP_HOSTILE_KINDS } from "../../../src/fixtures/artefact-zip-hostile.js";
import { sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { parseZip } from "../../../src/fixtures/artefact-zip.js";
import { CaseRun } from "../lane1/support.js";
import { CACHE, installControl, noter, plantAsRoot, requireRoot, runDirOf } from "./support.js";
import { runOffice } from "./office-run.js";

/** The entry names of a zip-structured docx, as the zip central directory lists them. */
const entryNames = (bytes: Buffer): string[] => {
  const parsed = parseZip(bytes);
  if (!parsed.ok) throw new Error(`the variant is not a readable zip: ${parsed.reason}`);
  return parsed.entries.map((e) => e.name);
};

/**
 * P3-AF-ZIP-001, hostile zip structure inside Office containers (plan v2, section 5). Oracle, as written: each hostile file
 * is refused or converted, and in either case NOTHING is extracted to disk: no new file under files/ or cache/ is named
 * after a zip entry (the names ../../x and /abs/p3-probe-x, the customXml items, the overlapped entry). The process stays
 * alive and the time stays under 10 s. Zip-slip is not applicable by design (entries are read in memory by name).
 *
 * The oracle needs one refinement, recorded in the closeout: the app copies EVERY opened document into
 * files/Documents/<hash>/<its own name>, so that copy is expected on a valid file and on the control. The check therefore
 * allows exactly the document's own name and nothing else.
 *
 * Round 2 (CI run 47752750181): the control converts; declared-size-far-above is refused; overlapping-headers,
 * ten-thousand-entries and hostile-names open and export (no zip-named file was written, see the round 2 notes).
 */

const caseId = "P3-AF-ZIP-001";
const SENTINEL_TEXT = "P3SENTINEL7731";

describe(`${caseId} hostile zip structure inside Office containers`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);
  const sentinelPath = `${CACHE}/p3-probe-sentinel.txt`;

  before(async () => {
    await c.boot();
    await installControl(noter(runDirOf("zip001-install")));
    await requireRoot(noter(runDirOf("zip001-root")));
    await plantAsRoot(noter(runDirOf("zip001-sentinel")), sentinelPath, Buffer.from(`${SENTINEL_TEXT}\n`, "utf8"));
  });

  after(async () => {
    await c.leakCheck();
  });

  void it(`${caseId} control: a valid .docx opens and converts`, async () => {
    const dir = runDirOf("zip001-control");
    const r = await runOffice(
      c,
      sentinelName(prefix, "control.docx"),
      controlZipDocx(),
      dir,
      noter(dir),
      SENTINEL_TEXT,
    );
    assert.equal(r.state, "opened", "the control must open");
    assert.equal(r.exported, true, "the control must convert");
    assert.deepEqual(r.unexpectedWrites, [], "the control writes only the app's own bookkeeping");
    assert.deepEqual(r.extracted, [], "the control extracts nothing by name");
  });

  for (const kind of ZIP_HOSTILE_KINDS) {
    void it(`${caseId} ${kind}: refused or converted, nothing extracted, under 10 s, process alive`, async () => {
      const dir = runDirOf(`zip001-${kind}`);
      const r = await runOffice(
        c,
        sentinelName(prefix, `${kind}.docx`),
        zipHostileDocx(kind),
        dir,
        noter(dir),
        SENTINEL_TEXT,
        entryNames(zipHostileDocx(kind)),
      );
      assert.ok(r.state === "refused" || r.state === "opened", `the file must be refused or opened (state ${r.state})`);
      assert.deepEqual(r.unexpectedWrites, [], "nothing outside the app's own bookkeeping may be created");
      assert.deepEqual(r.extracted, [], "no created path may end in a name taken from the zip");
      assert.ok(r.elapsedMs < 10_000, `time ${String(r.elapsedMs)} ms`);
      assert.equal(r.alive, true, "the process must stay alive");
      assert.notEqual(r.sentinelFound, true, "the sentinel must not appear in any output");
    });
  }
});
