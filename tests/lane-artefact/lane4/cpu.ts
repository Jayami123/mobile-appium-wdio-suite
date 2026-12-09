import { shell } from "../../../src/oracles/adb.js";

/**
 * Per-thread CPU ticks of one process, read from /proc/<pid>/task/<tid>/stat (utime + stime, clock ticks). The UI does not
 * matter for this signal: a parser that runs in a background thread shows up as ticks. The read is unprivileged (an app's
 * own /proc entries are readable by the shell). The comm name may contain spaces, so fields are counted after its ')'.
 */

export interface ThreadTicks {
  readonly tid: string;
  readonly comm: string;
  readonly ticks: number;
}

/** The ticks of every thread of `pid` now. Empty when the process is gone. */
export async function threadTicks(pid: number): Promise<ThreadTicks[]> {
  const out = await shell(
    `for t in /proc/${String(pid)}/task/*; do ` +
      `[ -r "$t/stat" ] || continue; ` +
      `echo "$(basename $t)|$(cat $t/comm 2>/dev/null)|$(sed 's/.*) //' $t/stat | awk '{print $12+$13}')"; ` +
      `done 2>/dev/null`,
  );
  const rows: ThreadTicks[] = [];
  for (const line of out.split(/\r?\n/)) {
    const [tid, comm, ticks] = line.split("|");
    if (tid === undefined || comm === undefined || ticks === undefined) continue;
    const n = Number(ticks);
    if (Number.isFinite(n)) rows.push({ tid, comm, ticks: n });
  }
  return rows;
}

/** The per-thread delta between two snapshots, largest first, and the total. */
export function tickDelta(
  before: readonly ThreadTicks[],
  after: readonly ThreadTicks[],
): { readonly total: number; readonly threads: readonly { readonly comm: string; readonly delta: number }[] } {
  const start = new Map(before.map((t) => [t.tid, t.ticks] as const));
  const threads = after
    .map((t) => ({ comm: t.comm, delta: t.ticks - (start.get(t.tid) ?? 0) }))
    .filter((t) => t.delta > 0)
    .sort((a, b) => b.delta - a.delta);
  return { total: threads.reduce((sum, t) => sum + t.delta, 0), threads };
}

/** The clock tick rate of the device (USER_HZ), for converting ticks to seconds. Almost always 100. */
export async function clockTicksPerSecond(): Promise<number> {
  const out = (await shell("getconf CLK_TCK 2>/dev/null || echo 100")).trim();
  const n = Number(out);
  return Number.isFinite(n) && n > 0 ? n : 100;
}
