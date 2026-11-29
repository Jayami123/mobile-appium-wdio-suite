import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { expectedDefect, namedSkip } from "./verdicts.js";

/**
 * Lane 4 verdict wrapper. Uses the shared verdict helpers for expectedDefect and namedSkip, and adds the statuses the lane
 * needs: pass and fail (from a case spec that ran), and deferred (a case the probe budget did not settle; it carries its
 * probe evidence and is not a pass). Writes artifacts/lane4-jop-offline-sync-conflicts/verdicts.json.
 */

export type LaneVerdictKind = "pass" | "fail" | "expected-defect" | "named-skip" | "deferred";

export interface LaneVerdict {
  readonly caseId: string;
  readonly kind: LaneVerdictKind;
  readonly evidence: string;
}

export function passVerdict(caseId: string, evidence: string): LaneVerdict {
  if (caseId.trim() === "") throw new Error("passVerdict: case id is required");
  if (evidence.trim() === "") throw new Error(`passVerdict(${caseId}): evidence (run id and artifact) is required`);
  return { caseId, kind: "pass", evidence };
}

export function failVerdict(caseId: string, evidence: string): LaneVerdict {
  if (caseId.trim() === "") throw new Error("failVerdict: case id is required");
  if (evidence.trim() === "") throw new Error(`failVerdict(${caseId}): evidence is required`);
  return { caseId, kind: "fail", evidence };
}

export function defectVerdict(caseId: string, evidence: string): LaneVerdict {
  const v = expectedDefect(caseId, evidence);
  return { caseId: v.id, kind: "expected-defect", evidence: v.evidence };
}

export function skipVerdict(caseId: string, reason: string): LaneVerdict {
  const v = namedSkip(reason);
  return { caseId, kind: "named-skip", evidence: v.reason };
}

export function deferredVerdict(caseId: string, evidence: string): LaneVerdict {
  if (caseId.trim() === "") throw new Error("deferredVerdict: case id is required");
  if (evidence.trim() === "") throw new Error(`deferredVerdict(${caseId}): evidence is required`);
  return { caseId, kind: "deferred", evidence };
}

/** Writes the verdict list as JSON. Refuses duplicate case ids: each case has exactly one verdict. */
export function writeVerdicts(path: string, verdicts: readonly LaneVerdict[]): void {
  const seen = new Set<string>();
  for (const v of verdicts) {
    if (seen.has(v.caseId)) throw new Error(`writeVerdicts: duplicate verdict for ${v.caseId}`);
    seen.add(v.caseId);
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify({ lane: "lane4-jop-offline-sync-conflicts", verdicts }, null, 2)}\n`, "utf8");
}
