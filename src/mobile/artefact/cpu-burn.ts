/**
 * The completion rule for a background CPU burn (P3-AF-REDOS-001). A sample is the cumulative CPU ticks of one thread
 * (utime + stime, clock ticks at USER_HZ = 100 per second) since the start of the open, at a whole second.
 *
 * Rule: the open is complete at second t when the ticks over the window [t, t + WINDOW_S] are below
 * MAX_RATE_TICKS_PER_S per second (5 ticks a second: 5% of one CPU). Completion time = t. If no such t exists in the
 * series, the open did not complete in the recorded window.
 */

export interface Sample {
  readonly seconds: number;
  readonly ticks: number;
}

export const WINDOW_S = 3;
export const MAX_RATE_TICKS_PER_S = 5;

/** The earliest second t whose following window stays under the rate, or undefined when none does. */
export function completionSecond(
  series: readonly Sample[],
  windowS: number = WINDOW_S,
  maxRate: number = MAX_RATE_TICKS_PER_S,
): number | undefined {
  const byTime = new Map(series.map((s) => [s.seconds, s.ticks] as const));
  const times = [...byTime.keys()].sort((a, b) => a - b);
  for (const t of times) {
    const end = byTime.get(t + windowS);
    const start = byTime.get(t);
    if (end === undefined || start === undefined) continue;
    if ((end - start) / windowS < maxRate) return t;
  }
  return undefined;
}

/** The ticks per second over the last `windowS` seconds of the series (the burn rate at the end). */
export function rateAtEnd(series: readonly Sample[], windowS: number = WINDOW_S): number | undefined {
  if (series.length === 0) return undefined;
  const last = series.reduce((a, b) => (b.seconds > a.seconds ? b : a));
  const before = series
    .filter((s) => s.seconds <= last.seconds - windowS)
    .reduce<Sample | undefined>((best, s) => (best === undefined || s.seconds > best.seconds ? s : best), undefined);
  if (before === undefined) return undefined;
  return (last.ticks - before.ticks) / (last.seconds - before.seconds);
}
