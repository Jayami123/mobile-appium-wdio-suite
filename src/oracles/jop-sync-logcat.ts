/**
 * Lane 4 sync-outcome oracle over logcat text. A sync reaches a terminal state when Joplin logs "Sync: finished"
 * (observed in every Lane 4 round). A failed request logs "Network request failed" before the finish line.
 * Pure functions: the spec reads logcat through adb and passes the text here.
 */

export interface SyncLog {
  readonly started: boolean;
  readonly finished: boolean;
  readonly networkError: boolean;
  readonly scheduledStarts: number;
}

export function parseSyncLog(logcat: string): SyncLog {
  return {
    started: /Sync: starting/.test(logcat),
    finished: /Sync: finished/.test(logcat),
    networkError: /Network request failed/.test(logcat),
    scheduledStarts: (logcat.match(/Starting scheduled sync/g) ?? []).length,
  };
}

/** Terminal-state rule used by every wait in this lane: finished, finished-after-error, or still running. */
export function syncTerminalState(log: SyncLog): "finished" | "finished-after-network-error" | "running" {
  if (!log.finished) return "running";
  return log.networkError ? "finished-after-network-error" : "finished";
}
