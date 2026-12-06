import { strict as assert } from "node:assert";
import { gate } from "../../../src/mobile/artefact/a11y-gate.js";
import { sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { CaseRun } from "../lane1/support.js";
import { ALLOWLIST, reach, SCREENS } from "./a11y-support.js";

/**
 * P3-AF-A11Y-001: a gate, interactive nodes on four screens have a name (text or description). Plan oracle: a page-source audit; a miss fails the job. A node is named when it or
 * any descendant has text or a description (Compose merges a clickable parent with its labelled child, D16); the strict-only misses (most of them, 12 of 14 on home) are
 * logged as observations. The screens and the audit are frozen from lane 2 discovery h2 (run 47637318033). The measured misses are two (the Create sheet's full-screen scrim, the
 * unlabelled switch beside `Haptic feedback`), both on the allowlist of docs/findings/P3-AF-BUG-003-controls-without-names-or-below-48-dp.md. An allowlist entry that no
 * longer matches fails the test (the defect is gone).
 *
 * Wait limits per test (seconds): see `reach` in a11y-support.ts: home 20, Create sheet 26, Settings 32, viewer 80. Per suite: boot 150 + 158 = 308.
 */
const caseId = "P3-AF-A11Y-001";

describe(`${caseId} every interactive node on four screens has a name`, () => {
  const c = new CaseRun();

  before(async () => {
    await c.boot();
  });

  after(async () => {
    await c.leakCheck();
  });

  for (const screen of SCREENS) {
    it(`${caseId} ${screen}: no unnamed interactive node except the filed findings`, async () => {
      try {
        const reached = await reach(c, screen, "names");
        const result = gate(screen, "unnamed", reached.audit.unnamedMerged, ALLOWLIST);
        for (const i of result.allowed)
          c.log(`${caseId} ${screen}: KNOWN FINDING P3-AF-BUG-003: unnamed ${i.cls} ${i.bounds}`);
        assert.deepEqual(
          result.failures.map((i) => `${i.cls} ${i.bounds}`),
          [],
          `unnamed interactive nodes on ${screen}`,
        );
        assert.deepEqual(
          result.stale.map((e) => e.match),
          [],
          `allowlist entries for ${screen} that no longer reproduce (remove them)`,
        );
      } catch (error) {
        await c.evidence(`a11y-001-${screen}`).catch(() => undefined);
        throw error;
      } finally {
        await c.cleanup(caseId, sentinelPrefix(c.runId, "P3-AF-A11Y"));
      }
    });
  }
});
