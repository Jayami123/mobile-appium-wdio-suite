// TEMPORARY discovery, removed before the PR is marked ready.
import { buildOpml, OPML_SIZES } from "../../../../src/fixtures/artefact-opml.js";
import { sentinelName, sentinelPrefix } from "../../../../src/mobile/artefact/sentinel.js";
import { CaseRun } from "../../lane1/support.js";
import { discDir, installControl, noter } from "./support.js";
import { openAndRecord } from "./open-probe.js";

/**
 * TEMPORARY discovery (P3-AF-REDOS-001, round 1, the 8 MiB cap run ONCE). The file is exactly at the cap of the
 * mind-map path (QuickPreviewActivity.kt:148, `require(f.length() < 8L shl 20)`), so the size check is expected to refuse
 * it at once, before the parser runs: the timing here shows whether the copy (which happens before the check) is the
 * expensive part. Recorded only. It runs in the last discovery job, after the 256 KiB to 1 MiB sizes.
 */

const caseId = "P3-AF-REDOS-CAP-DISC";

describe(`${caseId} discovery: the 8 MiB cap, once (records only)`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);

  before(async () => {
    await c.boot();
    await installControl(noter(discDir("disc-d6-install")));
  });

  afterEach(async () => {
    await c.resetToHome(10_000, 10_000);
  });

  after(async () => {
    await c.leakCheck();
  });

  void it("d6 outline-no-close 8 MiB: one run, time to outcome and the cap's behaviour recorded", async () => {
    const name = sentinelName(prefix, "outline-no-close-8m.opml");
    const result = await openAndRecord(
      c,
      "disc-d6-outline-8m",
      name,
      buildOpml("outline-no-close", OPML_SIZES["8m"]),
      60_000,
      true,
    );
    noter(discDir("disc-d6-outline-8m"))(
      `result: kind ${result.kind}, elapsed ${String(result.elapsedMs)} ms, pid ${String(result.pid)}`,
    );
  });
});
