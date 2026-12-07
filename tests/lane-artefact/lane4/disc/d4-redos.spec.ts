// TEMPORARY discovery, removed before the PR is marked ready.
import { buildOpml, OPML_VARIANTS } from "../../../../src/fixtures/artefact-opml.js";
import { sentinelName, sentinelPrefix } from "../../../../src/mobile/artefact/sentinel.js";
import { CaseRun } from "../../lane1/support.js";
import { discDir, installControl, noter } from "./support.js";
import { openAndRecord } from "./open-probe.js";

/**
 * TEMPORARY discovery (P3-AF-REDOS-001, round 1, sizes 256 KiB, 512 KiB and 1 MiB). Each OPML is opened as a mind map
 * through the picker route. Elapsed time from the tap to the outcome, the pid, meminfo and the top threads are recorded.
 * The ratio per doubling is computed by the closeout from these notes, not here. The 8 MiB run is in its own spec and job.
 */

const caseId = "P3-AF-REDOS-DISC";
const LIMIT_MS = 45_000;
const SIZES: readonly { readonly label: string; readonly bytes: number }[] = [
  { label: "256k", bytes: 256 * 1024 },
  { label: "512k", bytes: 512 * 1024 },
  { label: "1m", bytes: 1024 * 1024 },
];

describe(`${caseId} discovery: OPML tokenizer timing (records only)`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);

  before(async () => {
    await c.boot();
    await installControl(noter(discDir("disc-d4-install")));
  });

  afterEach(async () => {
    await c.resetToHome(10_000, 10_000);
  });

  after(async () => {
    await c.leakCheck();
  });

  for (const variant of OPML_VARIANTS) {
    for (const size of SIZES) {
      void it(`d4 ${variant} ${size.label}: time to outcome, pid and top threads recorded`, async () => {
        const name = sentinelName(prefix, `${variant}-${size.label}.opml`);
        const result = await openAndRecord(
          c,
          `disc-d4-${variant}-${size.label}`,
          name,
          buildOpml(variant, size.bytes),
          LIMIT_MS,
          true,
        );
        noter(discDir(`disc-d4-${variant}-${size.label}`))(
          `result: kind ${result.kind}, elapsed ${String(result.elapsedMs)} ms, pid ${String(result.pid)}`,
        );
      });
    }
  }
});
