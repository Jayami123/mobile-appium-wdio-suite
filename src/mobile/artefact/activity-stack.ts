/**
 * Readers for `dumpsys activity activities` (Android 14), for P3-AF-RACE-002: which activity is resumed on top, and which task each activity record is in. The format
 * is the one saved in lane 2 discovery (run 47637318033, `h3b-stack-*.txt`): `ActivityRecord{<hash> u0 <package>/<class> t<task>}` and a `ResumedActivity:` line.
 */
export interface ActivityRef {
  readonly pkg: string;
  /** The class as printed (`.preview.QuickPreviewActivity` or a full name). */
  readonly cls: string;
  readonly task: number;
}

const RECORD = /ActivityRecord\{\S+ u\d+ ([\w.]+)\/(\S+?) t(-?\d+)\b/;

/** The resumed activity of the focused root task (the `ResumedActivity:` line), or undefined. */
export function resumedActivity(dump: string): ActivityRef | undefined {
  for (const line of dump.split(/\r?\n/)) {
    if (!/^\s*ResumedActivity:/.test(line)) continue;
    const m = RECORD.exec(line);
    if (m?.[1] !== undefined && m[2] !== undefined && m[3] !== undefined)
      return { pkg: m[1], cls: m[2], task: Number(m[3]) };
  }
  return undefined;
}

/** Every activity in a task's history (`Hist #n:` lines), with its task id; an activity that is only a `mLastPausedActivity` is not listed. */
export function historyActivities(dump: string): ActivityRef[] {
  const out: ActivityRef[] = [];
  for (const line of dump.split(/\r?\n/)) {
    if (!/^\s*\* Hist\s+#\d+:/.test(line)) continue;
    const m = RECORD.exec(line);
    if (m?.[1] !== undefined && m[2] !== undefined && m[3] !== undefined)
      out.push({ pkg: m[1], cls: m[2], task: Number(m[3]) });
  }
  return out;
}

export const sameClass = (ref: ActivityRef | undefined, cls: string): boolean =>
  ref !== undefined && (ref.cls === cls || ref.cls.endsWith(cls.replace(/^\.?/, ".")) || ref.cls.endsWith(`/${cls}`));

/** The activity refs in `dump` whose class ends with `cls` (for example `QuickPreviewActivity`). */
export const findActivities = (dump: string, cls: string): ActivityRef[] =>
  historyActivities(dump).filter((a) => a.cls.endsWith(cls));
