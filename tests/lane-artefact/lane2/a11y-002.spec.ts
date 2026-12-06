import { strict as assert } from "node:assert";
import { gate } from "../../../src/mobile/artefact/a11y-gate.js";
import { MIN_TARGET_DP } from "../../../src/mobile/artefact/audit.js";
import { DeviceState } from "../../../src/mobile/artefact/device-state.js";
import { sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { CaseRun } from "../lane1/support.js";
import { ALLOWLIST, reach, SCREENS } from "./a11y-support.js";

/**
 * P3-AF-A11Y-002: a gate, touch targets of at least 48 dp, and font scale 2.0 keeps the primary actions on screen. Plan oracle: bounds divided by the density, inside the display.
 * Two groups, one suite each. Targets (font scale 1.0): every NAMED interactive node is at least 48 dp on both axes, except the allowlist of
 * docs/findings/P3-AF-BUG-003-controls-without-names-or-below-48-dp.md (measured in discovery h2, run 47637318033: the four home tabs 46 dp high, the viewer's `Back` 42 dp wide and
 * `Draw` 35 dp wide); a stale entry fails. Font scale 2.0 (set with `settings put system font_scale 2.0`, restored and read back in `after`): every named interactive node of the four
 * screens is fully inside the display. The CONFOUND is recorded in the log: the CI display is 320x640 at 160 dpi, so 1 dp is 1 px and a 2.0 font scale on a screen this small is
 * the hardest case; the result says nothing about a phone. Measured at scale 2.0 in discovery: no node outside the display on any of the four screens.
 *
 * Wait limits per test (seconds): see `reach`: home 20, Create sheet 26, Settings 32, viewer 80. Per suite: boot 150 + 158 = 308 (targets), 308 + the font-scale set 0 (font).
 */
const caseId = "P3-AF-A11Y-002";

describe(`${caseId} touch targets of at least ${String(MIN_TARGET_DP)} dp (font scale 1.0)`, () => {
  const c = new CaseRun();

  before(async () => {
    await c.boot();
  });

  after(async () => {
    await c.leakCheck();
  });

  for (const screen of SCREENS) {
    it(`${caseId} ${screen}: no named target below ${String(MIN_TARGET_DP)} dp except the filed findings`, async () => {
      try {
        const reached = await reach(c, screen, "targets");
        const result = gate(screen, "small", reached.audit.small, ALLOWLIST);
        for (const i of result.allowed)
          c.log(
            `${caseId} ${screen}: KNOWN FINDING P3-AF-BUG-003: ${i.name} is ${String(i.widthDp)} x ${String(i.heightDp)} dp`,
          );
        assert.deepEqual(
          result.failures.map((i) => `${i.name} ${String(i.widthDp)}x${String(i.heightDp)}`),
          [],
          `targets below ${String(MIN_TARGET_DP)} dp on ${screen}`,
        );
        assert.deepEqual(
          result.stale.map((e) => e.match),
          [],
          `allowlist entries for ${screen} that no longer reproduce (remove them)`,
        );
      } catch (error) {
        await c.evidence(`a11y-002-${screen}`).catch(() => undefined);
        throw error;
      } finally {
        await c.cleanup(caseId, sentinelPrefix(c.runId, "P3-AF-A11Y"));
      }
    });
  }
});

describe(`${caseId} font scale 2.0 keeps the primary actions on screen`, () => {
  const c = new CaseRun();
  const state = new DeviceState(deviceSh);

  before(async () => {
    await state.setFontScale(2);
    c.log(
      `${caseId}: CONFOUND: the display is 320x640 at 160 dpi (1 dp = 1 px); font scale 2.0 here says nothing about a phone`,
    );
    await c.boot();
  });

  after(async () => {
    try {
      await state.restoreAll();
    } finally {
      await c.leakCheck();
    }
  });

  for (const screen of SCREENS) {
    it(`${caseId} ${screen}: every named interactive node is inside the display at font scale 2.0`, async () => {
      try {
        const reached = await reach(c, screen, "font");
        assert.deepEqual(
          reached.audit.outside.map((i) => `${i.name} ${i.bounds}`),
          [],
          `named interactive nodes outside the ${String(reached.width)}x${String(reached.height)} display on ${screen} at font scale 2.0`,
        );
      } catch (error) {
        await c.evidence(`a11y-002-font-${screen}`).catch(() => undefined);
        throw error;
      } finally {
        await c.cleanup(caseId, sentinelPrefix(c.runId, "P3-AF-A11Y"));
      }
    });
  }
});
