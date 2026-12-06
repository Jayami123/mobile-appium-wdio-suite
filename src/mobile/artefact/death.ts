/**
 * Why did the app process go away? Reads a logcat dump for one package. A guard classifier: it reports what the log
 * shows and nothing else, and says nothing about a cause the log does not name. The patterns are the stock Android ones
 * (ActivityManager, lowmemorykiller, the Java and native crash headers). A true positive for the Artefact package has not
 * been seen at the time of writing (the first observation of an app death, run 47577404859, left no logcat).
 */
export interface DeathVerdict {
  /** `am_proc_died` in the events buffer: the process ended, whatever the reason. */
  readonly procDied: boolean;
  readonly oomKill: boolean;
  readonly javaOom: boolean;
  readonly nativeCrash: boolean;
  readonly javaCrash: boolean;
  readonly lines: readonly string[];
}

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function classifyDeath(log: string, appPackage: string): DeathVerdict {
  const pkg = escape(appPackage);
  const lines = log.split(/\r?\n/);
  const hits: string[] = [];
  let procDied = false;
  let oomKill = false;
  let javaOom = false;
  let nativeCrash = false;
  let javaCrash = false;
  const killed = new RegExp(
    `(Killing \\d+:${pkg}\\b.*(?:low mem|lowmem|memory|excessive))|(lowmemorykiller.*${pkg})|(am_kill.*${pkg}.*(?:low|mem))`,
    "i",
  );
  const fatalSignal = new RegExp(`Fatal signal \\d+ \\(\\w+\\).*(?:${pkg}|>>> ${pkg})`);
  const died = new RegExp(`am_proc_died.*\\b${pkg}\\b`);
  lines.forEach((line, index) => {
    if (died.test(line)) {
      procDied = true;
      hits.push(line.trim());
    }
    if (killed.test(line)) {
      oomKill = true;
      hits.push(line.trim());
    }
    if (/OutOfMemoryError/.test(line)) {
      javaOom = true;
      hits.push(line.trim());
    }
    if (fatalSignal.test(line)) {
      nativeCrash = true;
      hits.push(line.trim());
    }
    if (new RegExp(`Process: ${pkg}(,|\\s|$)`).test(line)) {
      const header = lines.slice(Math.max(0, index - 3), index).some((l) => /FATAL EXCEPTION/.test(l));
      if (header) {
        javaCrash = true;
        hits.push(line.trim());
      }
    }
  });
  return { procDied, oomKill, javaOom, nativeCrash, javaCrash, lines: hits.slice(0, 12) };
}

export const diedFromLog = (v: DeathVerdict): boolean =>
  v.procDied || v.oomKill || v.javaOom || v.nativeCrash || v.javaCrash;

/** lmkd's `killinfo` event names the killed pid first: `killinfo: [<pid>,<uid>,<oom_score_adj>,...]`. True for any of `pids`. */
export function lmkdKillOf(log: string, pids: readonly number[]): boolean {
  const wanted = new Set(pids.filter((p) => Number.isInteger(p) && p > 0));
  return log.split(/\r?\n/).some((line) => {
    const m = /killinfo: \[(\d+),/.exec(line);
    return m?.[1] !== undefined && wanted.has(Number(m[1]));
  });
}
