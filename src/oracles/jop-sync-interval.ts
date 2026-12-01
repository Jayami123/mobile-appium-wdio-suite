/**
 * Lane 4: the Joplin "Synchronization interval" that the SYNC-002 wait is sized from.
 *
 * The spec reads the displayed value and never opens the dropdown. Run 5 (46680534971) showed why: a tap on the interval row
 * opened the option list over the WebDAV form. Evidence for the option set and the value: the Synchronization screen dump of
 * CI run 46680534971, artifact cut-restore/006-sync-interval-after, lists Disabled, 5 minutes, 10 minutes and 30 minutes, and
 * "5 minutes" is the value shown (the shortest recognised option and the default). The pinned Joplin source could not be read
 * from this session (HTTP 403), so the interval's scheduling behaviour is not confirmed from source.
 */

export interface IntervalChoice {
  readonly label: string;
  readonly minutes: number;
}

/** The only interval value this lane accepts. Any other displayed value fails the precondition. */
export const EXPECTED_INTERVAL: IntervalChoice = { label: "5 minutes", minutes: 5 };

/** Wait after restore: the interval plus a fixed margin for the scheduled sync to fire and finish (5 min + 120 s = 420 s). */
export function postRestoreWaitMs(choice: IntervalChoice, marginMs = 120_000): number {
  return choice.minutes * 60_000 + marginMs;
}
