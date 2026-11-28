/**
 * Verdict helpers, same shape as P1/P2/P4. expectedDefect() is only for a proven product bug with evidence;
 * namedSkip() is only for a documented environment gap. Both refuse empty justification.
 */

export interface ExpectedDefect {
  readonly kind: "expected-defect";
  readonly id: string;
  readonly evidence: string;
}

export interface NamedSkip {
  readonly kind: "named-skip";
  readonly reason: string;
}

export function expectedDefect(id: string, evidence: string): ExpectedDefect {
  if (id.trim() === "") throw new Error("expectedDefect: id is required");
  if (evidence.trim() === "") throw new Error(`expectedDefect(${id}): evidence (artifact or run id) is required`);
  return { kind: "expected-defect", id, evidence };
}

export function namedSkip(reason: string): NamedSkip {
  if (reason.trim() === "") throw new Error("namedSkip: a documented reason is required");
  return { kind: "named-skip", reason };
}
