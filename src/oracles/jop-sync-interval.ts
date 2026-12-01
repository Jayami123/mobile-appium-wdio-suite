/**
 * Lane 4: chooses the shortest Joplin "Synchronization interval" option from the labels on the dropdown's dump. The labels
 * are read at run time, so the spec never assumes an option exists. Observed labels: "5 minutes" was the value shown on the
 * Synchronization screen in earlier probe dumps. "Disabled" and labels this function does not recognise are not candidates.
 */

export interface IntervalChoice {
  readonly label: string;
  readonly minutes: number;
}

const UNIT_MINUTES: Readonly<Record<string, number>> = {
  minute: 1,
  minutes: 1,
  hour: 60,
  hours: 60,
  day: 1440,
  days: 1440,
};

/** The shortest recognised interval among the labels. Throws when none is recognised (fail closed, no guessing). */
export function shortestInterval(labels: readonly string[]): IntervalChoice {
  let best: IntervalChoice | undefined;
  for (const raw of labels) {
    const label = raw.trim();
    const m = /^(\d+) (minute|minutes|hour|hours|day|days)$/.exec(label);
    if (m === null) continue;
    const minutes = Number(m[1]) * (UNIT_MINUTES[m[2] ?? ""] ?? 0);
    if (minutes <= 0) continue;
    if (best === undefined || minutes < best.minutes) best = { label, minutes };
  }
  if (best === undefined) {
    throw new Error("precondition: no recognised Synchronization interval option on the dropdown");
  }
  return best;
}

/** Wait after restore: the chosen interval plus a fixed margin for the scheduled sync to fire and finish. */
export function postRestoreWaitMs(choice: IntervalChoice, marginMs = 120_000): number {
  return choice.minutes * 60_000 + marginMs;
}
