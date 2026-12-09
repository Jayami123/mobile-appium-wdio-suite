import { strict as assert } from "node:assert";
import { controlDocx, officeHostileDocx } from "../../../src/fixtures/artefact-office-hostile.js";
import { sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { CaseRun } from "../lane1/support.js";
import { CACHE, installControl, noter, plantAsRoot, requireRoot, runDirOf } from "./support.js";
import { expectDefect } from "../../../src/mobile/artefact/known-bug.js";
import { REFUSAL_LIMIT_MS, runOffice } from "./office-run.js";

/**
 * P3-AF-XXE-001, Office files with a DOCTYPE, entity bombs and deep or large XML (plan v2, section 5). Oracle, as written:
 * hostile files are refused with an error, never convert, never read the local file (the sentinel planted in the app cache
 * is absent from any output), take under 10 s, and the process stays alive. The control, a plain .docx, converts.
 *
 * Observed in round 2 (CI run 47752750181): the control converts (open about 4.8 s, export about 1 s, 8151 bytes); the
 * external-entity, billion-laughs and depth-300 files are refused (the app returns to the home screen, no error text is
 * on screen). The 49 MiB document part converted (not refused): the row is asserted as the oracle says and is RED.
 * The refusal shows no error text (an observation for the closeout, not asserted here).
 */

const caseId = "P3-AF-XXE-001";
const SENTINEL_TEXT = "P3SENTINEL7731";

describe(`${caseId} Office files with DOCTYPE, entity bombs and deep or large XML`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);
  const sentinelPath = `${CACHE}/p3-probe-sentinel.txt`;

  before(async () => {
    await c.boot();
    await installControl(noter(runDirOf("xxe001-install")));
    await requireRoot(noter(runDirOf("xxe001-root")));
    await plantAsRoot(noter(runDirOf("xxe001-sentinel")), sentinelPath, Buffer.from(`${SENTINEL_TEXT}\n`, "utf8"));
  });

  after(async () => {
    await c.leakCheck();
  });

  void it(`${caseId} control: a plain .docx opens and converts to PDF`, async () => {
    const dir = runDirOf("xxe001-control");
    const r = await runOffice(c, sentinelName(prefix, "control.docx"), controlDocx(), dir, noter(dir), SENTINEL_TEXT);
    assert.equal(r.state, "opened", "the control must open");
    assert.equal(r.exported, true, "the control must convert to PDF");
    assert.ok((r.exportBytes ?? 0) > 0, "the converted PDF must have bytes");
  });

  for (const kind of ["external-entity", "billion-laughs", "depth-300", "part-49-mib"] as const) {
    void it(`${caseId} ${kind}: refused with an error, no conversion, no sentinel, under 10 s, process alive`, async () => {
      const dir = runDirOf(`xxe001-${kind}`);
      const r = await runOffice(
        c,
        sentinelName(prefix, `${kind}.docx`),
        officeHostileDocx(kind, sentinelPath),
        dir,
        noter(dir),
        SENTINEL_TEXT,
      );
      const labelled = (): Promise<void> => {
        assert.equal(
          r.state,
          "refused",
          `the file must be refused within ${String(REFUSAL_LIMIT_MS)} ms (state ${r.state})`,
        );
        assert.ok(r.elapsedMs < 10_000, `refusal time ${String(r.elapsedMs)} ms`);
        assert.equal(r.exported, false, "a refused file must not convert");
        assert.notEqual(r.sentinelFound, true, "the sentinel must not appear in any output");
        return Promise.resolve();
      };
      if (kind === "part-49-mib") {
        // Known bug P3-AF-FIND-004: the engine's cap says refused, the app converts the 49 MiB part (two observations:
        // discovery 47752750181 and spec 47756981846). Only this row carries the marker.
        await expectDefect(
          "P3-AF-FIND-004",
          "discovery 47752750181 (document, styles, numbering) and spec 47756981846: the 49 MiB part converts to a 7,410-byte PDF",
          labelled,
          (line) => {
            noter(dir)(line);
          },
        );
      } else {
        await labelled();
      }
      assert.equal(r.alive, true, "the process must stay alive");
    });
  }
});
