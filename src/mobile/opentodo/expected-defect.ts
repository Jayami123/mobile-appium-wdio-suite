import { AssertionError } from "node:assert";
import { expectedDefect, type ExpectedDefect } from "../../oracles/verdicts.js";

/**
 * The wrapper for a proven product bug (`expectedDefect` in src/oracles/verdicts.ts records the id and the evidence). `check`
 * holds ONLY the assertion that states the correct behaviour; guards (no crash, no 5xx, the page is still open, cleanup) stay
 * outside it, so a wrong failure can never hide in here.
 *
 * - `check` throws an AssertionError: the bug is still there, the case passes and says so.
 * - `check` passes: the bug is gone (or never reproduced); the case FAILS, so the expectation is removed on purpose (inversion).
 * - `check` throws anything else (a timeout, an adb error): that is not the bug, and it is rethrown.
 */
export async function expectDefect(
  id: string,
  evidence: string,
  check: () => Promise<void> | void,
  log: (line: string) => void,
): Promise<ExpectedDefect> {
  const defect = expectedDefect(id, evidence);
  try {
    await check();
  } catch (error) {
    if (error instanceof AssertionError) {
      log(`EXPECTED DEFECT ${id} observed: ${error.message.split(/\r?\n/)[0] ?? ""} (evidence: ${evidence})`);
      return defect;
    }
    throw error;
  }
  throw new Error(
    `EXPECTED DEFECT ${id} NO LONGER FAILS: the correct behaviour held, so the product bug may be fixed; remove the expectation (evidence: ${evidence})`,
  );
}
