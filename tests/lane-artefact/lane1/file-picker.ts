import { type Format } from "../../../src/fixtures/artefact-hostile.js";
import { EXPECTED } from "../../../src/mobile/artefact/outcome.js";
import { CaseRun, freeBytes, KINDS, runPickerVariant } from "./support.js";

/**
 * P3-AF-FILE-001, the picker half: the valid file of the format (the positive control) and its four hostile variants
 * (truncated, zero-byte, wrong-type, oversized), handed to the app through the picker route. The oracle is the plan's: no
 * crash or ANR, the source file's hash unchanged, an error shown where the file cannot be opened. The expected outcome of
 * each variant was observed first, in run 47577404859, and is pinned in `EXPECTED`.
 *
 * Wait limits per case (seconds): placing 10, picker route 54, outcome 12, reset in `afterEach` 30 = 106. Per suite: the boot
 * hook 150 plus five cases at 106 = 680, at or below 720. Measured in run 47577404859: about 20 s per variant.
 */
export function registerPickerSuite(format: Format): void {
  const caseId = "P3-AF-FILE-001";
  describe(`${caseId} ${format}: valid and hostile files through the picker`, () => {
    const c = new CaseRun();
    let free: number | undefined;

    before(async () => {
      await c.boot();
      free = await freeBytes();
      c.log(`free space on /sdcard: ${String(free)} bytes`);
    });

    afterEach(async () => {
      await c.resetToHome();
    });

    after(async () => {
      await c.leakCheck();
    });

    for (const kind of KINDS) {
      const expected = EXPECTED[format][kind];
      it(`${caseId} ${format} ${kind}: ${expected.kind === "viewer" ? "opens in the viewer" : "shows an error"}`, async () => {
        await runPickerVariant(c, caseId, format, kind, free);
      });
    }
  });
}
