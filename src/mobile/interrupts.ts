/**
 * Pure decision logic for "interrupt" screens (prompts and dialogs that can open over the expected screen) and for the
 * quiet period after landing. OpenTodo's welcome dialog opens seconds after its task list is first shown
 * (run 47405274481, p3-ot-smoke dump 007), so one sighting of a screen is not enough.
 */

export interface Observation {
  /** False when the screen could not be read at all. */
  readonly readable: boolean;
  /** Ids of the interrupts on screen, in handler-table order. */
  readonly interrupts: readonly string[];
  /** Whether the expected screen is showing. True when there is no expected screen. */
  readonly targetPresent: boolean;
}

export interface QuietState {
  readonly clearSinceMs: number | undefined;
}

export type Decision =
  { readonly kind: "handle"; readonly id: string } | { readonly kind: "wait" } | { readonly kind: "clear" };

export const NOT_QUIET: QuietState = { clearSinceMs: undefined };

/**
 * "handle": an interrupt is up. "clear": the expected screen has shown with no interrupt for `quietMs` without a break.
 * "wait": anything else. Any break (interrupt, unreadable screen, missing target) restarts the quiet period.
 */
export function decide(
  observation: Observation,
  nowMs: number,
  state: QuietState,
  quietMs: number,
): { decision: Decision; state: QuietState } {
  if (!observation.readable) return { decision: { kind: "wait" }, state: NOT_QUIET };
  const first = observation.interrupts[0];
  if (first !== undefined) return { decision: { kind: "handle", id: first }, state: NOT_QUIET };
  if (!observation.targetPresent) return { decision: { kind: "wait" }, state: NOT_QUIET };
  const since = state.clearSinceMs ?? nowMs;
  const decision: Decision = nowMs - since >= quietMs ? { kind: "clear" } : { kind: "wait" };
  return { decision, state: { clearSinceMs: since } };
}
