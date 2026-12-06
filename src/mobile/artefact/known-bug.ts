import { expectedDefect } from "../../oracles/verdicts.js";

/**
 * The known-bug test of this repo's `expectedDefect()` (src/oracles/verdicts.ts only returns an object; no spec used it
 * before this one). It is the equivalent of `test.fail()`: the labelled assertion must FAIL while the defect exists. A pass
 * means the defect no longer reproduces, which is reported as a failure so that the marker is removed on purpose, never
 * left to hide a fix. Only the labelled assertion goes inside; the case's guard test holds everything else.
 */
export class DefectGone extends Error {
  constructor(id: string) {
    super(`${id} no longer reproduces: remove the expected-defect marker and the finding's open status`);
    this.name = "DefectGone";
  }
}

export async function expectDefect(
  id: string,
  evidence: string,
  labelled: () => Promise<void>,
  log: (line: string) => void,
): Promise<void> {
  const defect = expectedDefect(id, evidence);
  try {
    await labelled();
  } catch (error) {
    log(
      `${defect.id}: failed as expected (${error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? "") : "error"}); evidence ${defect.evidence}`,
    );
    return;
  }
  throw new DefectGone(defect.id);
}
