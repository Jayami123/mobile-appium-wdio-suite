import { strict as assert } from "node:assert";
import { OPML_SIZES } from "../../../src/fixtures/artefact-opml.js";
import { expectDefect } from "../../../src/mobile/artefact/known-bug.js";
import { CaseRun } from "../lane1/support.js";
import { installControl, noter, runDirOf } from "./support.js";
import { runRedos } from "./redos-run.js";

/**
 * P3-AF-REDOS-001, the outline-no-close variant at 256 KiB, 512 KiB and 1 MiB, opened with "Open with" (job
 * p3-af-l4-redos-outline). Oracle, as the case list writes it: the time from open to completion is measured, and the open
 * must complete within 10 s (the 1 MiB file fails when it takes over 10 s). Completion is the rule in cpu-burn.ts: the
 * DefaultDispatch burn falls under 5 ticks a second for 3 s. The ratio per doubling is reported only when the files
 * complete; a file that does not complete within 60 s is recorded as such.
 *
 * Round 3 (CI run 47756981846): the burn runs at about 100 ticks a second for the whole 30 s window, every size, and the
 * screen stays on its preview. These rows are RED; this spec's first run is the second observation (the discovery run
 * 47752750181 was the first). No known-bug marker yet, by request.
 */

const caseId = "P3-AF-REDOS-001";
const LIMIT_S = 10;
const VARIANT = "outline-no-close";

describe(`${caseId} ${VARIANT}: the mind map open completes within 10 s`, () => {
  const c = new CaseRun();

  before(async () => {
    await c.boot();
    await installControl(noter(runDirOf("redos-outline-install")));
  });

  afterEach(async () => {
    await c.resetToHome(10_000, 10_000);
  });

  after(async () => {
    await c.leakCheck();
  });

  for (const [label, bytes] of [
    ["256k", OPML_SIZES["256k"]],
    ["512k", OPML_SIZES["512k"]],
    ["1m", OPML_SIZES["1m"]],
  ] as const) {
    void it(`${caseId} ${VARIANT} ${label}: opens and completes within ${String(LIMIT_S)} s`, async () => {
      const dir = runDirOf(`redos-outline-${label}`);
      const note = noter(dir);
      const uri = `content://com.p3probe.control.names/doc/opml-${VARIANT}-${String(bytes)}`;
      note(`target ${uri} (${String(bytes)} bytes)`);
      const r = await runRedos(uri, dir, note);
      // Known bug P3-AF-BUG-008: the labelled assertion must fail while the burn lasts (two observations: runs
      // 47756981846 and 48075571839). The control row of this family (redos-control) is green in the same run family.
      await expectDefect(
        "P3-AF-BUG-008",
        "runs 47756981846 and 48075571839: the hostile OPML burns DefaultDispatch for the whole 60 s window; the well-formed control completes",
        () => {
          assert.ok(
            r.completion !== undefined && r.completion <= LIMIT_S,
            `the open must complete within ${String(LIMIT_S)} s; completion second ${String(r.completion)} (undefined: not finished within 60 s)`,
          );
          return Promise.resolve();
        },
        (line) => {
          noter(dir)(line);
        },
      );
    });
  }
});
