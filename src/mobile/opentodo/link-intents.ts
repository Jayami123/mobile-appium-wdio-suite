/**
 * Counts view intents that the system started for given URL schemes, from `logcat -d` text. ActivityTaskManager logs
 * `START u0 {act=android.intent.action.VIEW dat=<scheme>:… …}` for every started activity. Fail-safe: a log without any
 * ActivityTaskManager START line at all cannot show that nothing started, so `startLogSeen` is false then.
 */
export interface ViewIntentScan {
  readonly startLogSeen: boolean;
  readonly viewIntents: readonly string[];
}

export function scanViewIntents(logcat: string, schemes: readonly string[]): ViewIntentScan {
  const lines = logcat.split(/\r?\n/);
  const start = lines.filter((l) => /ActivityTaskManager.*START u0/.test(l));
  const wanted = schemes.map((s) => s.toLowerCase());
  const viewIntents = start
    .filter((l) => /act=android\.intent\.action\.VIEW/.test(l))
    .filter((l) => {
      const dat = /dat=([A-Za-z][A-Za-z0-9+.-]*):/.exec(l)?.[1]?.toLowerCase();
      return dat !== undefined && wanted.includes(dat);
    })
    // The scheme only: the rest of the line may hold the link target.
    .map((l) => `VIEW ${/dat=([A-Za-z][A-Za-z0-9+.-]*):/.exec(l)?.[1] ?? "?"}:`);
  return { startLogSeen: start.length > 0, viewIntents };
}
