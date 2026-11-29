/**
 * Lane 1 (nc-offline-sync) verdict wrapper. Builds on src/oracles/verdicts.ts (expectedDefect, namedSkip), which is not
 * edited. Adds the case id, the evidence references and the verdicts.json writer.
 *
 * Kinds: pass; expected-defect (reproduced in at least two separate CI runs, the real assertion kept); named-skip (a
 * documented gap with a reason); deferred (owner-approved exit when the probe cap is reached with the gate still open;
 * the reason and the probe evidence are mandatory). Every case id appears exactly once.
 */
import { expectedDefect, namedSkip } from "./verdicts.js";

export const LANE1_CASE_IDS = [
  "P3-NC-OFF-001",
  "P3-NC-OFF-002",
  "P3-NC-OFF-003",
  "P3-NC-OFF-004",
  "P3-NC-OFF-005",
  "P3-NC-OFF-006",
  "P3-NC-OFF-007",
  "P3-NC-OFF-008",
] as const;
export type Lane1CaseId = (typeof LANE1_CASE_IDS)[number];

export type Lane1Verdict =
  | { readonly caseId: Lane1CaseId; readonly kind: "pass"; readonly evidence: string }
  | {
      readonly caseId: Lane1CaseId;
      readonly kind: "expected-defect";
      readonly defectId: string;
      readonly evidence: string;
      readonly runs: readonly string[];
    }
  | { readonly caseId: Lane1CaseId; readonly kind: "named-skip"; readonly reason: string; readonly evidence: string }
  | { readonly caseId: Lane1CaseId; readonly kind: "deferred"; readonly reason: string; readonly evidence: string };

function requireCaseId(caseId: string): Lane1CaseId {
  if (!(LANE1_CASE_IDS as readonly string[]).includes(caseId)) throw new Error(`unknown Lane 1 case id ${caseId}`);
  return caseId as Lane1CaseId;
}

function requireText(label: string, value: string): string {
  if (value.trim() === "") throw new Error(`${label} is required`);
  return value;
}

export function passVerdict(caseId: string, evidence: string): Lane1Verdict {
  return { caseId: requireCaseId(caseId), kind: "pass", evidence: requireText("pass evidence", evidence) };
}

/** Only for a proven product bug. Reproduced in at least two separate runs; the real assertion stays in the spec. */
export function expectedDefectVerdict(
  caseId: string,
  defectId: string,
  runs: readonly string[],
  evidence: string,
): Lane1Verdict {
  const distinct = new Set(runs.map((r) => r.trim()).filter((r) => r !== ""));
  if (distinct.size < 2)
    throw new Error(`expectedDefect(${defectId}): reproduction in at least two separate runs is required`);
  const built = expectedDefect(defectId, requireText("expectedDefect evidence", evidence));
  return {
    caseId: requireCaseId(caseId),
    kind: "expected-defect",
    defectId: built.id,
    evidence: built.evidence,
    runs: [...distinct],
  };
}

/** Only for a documented environment gap (missing UI, primitive unavailable on the image). */
export function namedSkipVerdict(caseId: string, reason: string, evidence: string): Lane1Verdict {
  const built = namedSkip(requireText("namedSkip reason", reason));
  return {
    caseId: requireCaseId(caseId),
    kind: "named-skip",
    reason: built.reason,
    evidence: requireText("namedSkip evidence", evidence),
  };
}

/** Owner-approved exit: the probe cap was reached with this gate still open. Reason and probe evidence are required. */
export function deferredVerdict(caseId: string, reason: string, evidence: string): Lane1Verdict {
  return {
    caseId: requireCaseId(caseId),
    kind: "deferred",
    reason: requireText("deferred reason", reason),
    evidence: requireText("deferred evidence", evidence),
  };
}

/** Every case id exactly once. Throws with the ids that are missing or repeated. */
export function assertEveryCaseOnce(verdicts: readonly Lane1Verdict[]): void {
  const seen = verdicts.map((v) => v.caseId);
  const missing = LANE1_CASE_IDS.filter((id) => !seen.includes(id));
  const repeated = LANE1_CASE_IDS.filter((id) => seen.filter((s) => s === id).length > 1);
  if (missing.length > 0 || repeated.length > 0) {
    throw new Error(`verdicts: missing [${missing.join(", ")}] repeated [${repeated.join(", ")}]`);
  }
}

/** The machine-readable file uploaded with the artifacts. Stable key order; no secrets are ever in a verdict. */
export function verdictsJson(verdicts: readonly Lane1Verdict[]): string {
  assertEveryCaseOnce(verdicts);
  const ordered = [...verdicts].sort((a, b) => LANE1_CASE_IDS.indexOf(a.caseId) - LANE1_CASE_IDS.indexOf(b.caseId));
  return `${JSON.stringify({ lane: "p3-nc-offline-sync", verdicts: ordered }, null, 2)}\n`;
}
