/**
 * Deep-idle (Doze) primitive for the Lane 1 cases. Evidence: probe runs 46195136387, 46196202935, 46196757442,
 * 46197332805, 46197957240, 46198567559, 46199144167 and 46199668235 (deep idle reached in 8 of 8 runs with
 * `enable deep` before `force-idle`).
 * Lane 0 only ran `force-idle` without enabling deep first, which printed "Unable to go deep idle; not enabled".
 * `force-idle light` is refused on this image ("Unable to go light idle; stopped at ACTIVE"), so only deep is used.
 * `cmd activity set-standby-bucket` and `am set-standby-bucket` had no effect (bucket stays 5 after a set).
 *
 * Pure builders and parsers only.
 */

export const DEEP_IDLE = {
  enable: "dumpsys deviceidle enable deep",
  forceIdle: "cmd deviceidle force-idle",
  state: "dumpsys deviceidle get deep",
  unforce: "cmd deviceidle unforce",
  disableDeep: "dumpsys deviceidle disable deep",
} as const;

export type DeepState = "IDLE" | "ACTIVE";

/** Reads `dumpsys deviceidle get deep` output. Anything other than IDLE or ACTIVE is an error, never a guess. */
export function parseDeepState(output: string): DeepState {
  const value = output.trim();
  if (value === "IDLE") return "IDLE";
  if (value === "ACTIVE") return "ACTIVE";
  throw new Error(`parseDeepState: unexpected deep state (length ${String(value.length)})`);
}

/** True only when the force-idle output confirms deep idle was entered. */
export function forcedIntoDeepIdle(forceIdleOutput: string): boolean {
  return /Now forced in to deep idle mode/.test(forceIdleOutput);
}

/**
 * The idle window is proven only when deep is ACTIVE before, the forced command confirms deep idle, and deep reads IDLE
 * during the window. Restore is a separate check (unforce, disable deep, then ACTIVE).
 */
export function deepIdleProven(before: DeepState, forceOutput: string, during: DeepState): boolean {
  return before === "ACTIVE" && forcedIntoDeepIdle(forceOutput) && during === "IDLE";
}

/** Restore is complete only when deep reads ACTIVE again after unforce and disable deep. */
export function deepIdleRestored(finalState: DeepState): boolean {
  return finalState === "ACTIVE";
}
