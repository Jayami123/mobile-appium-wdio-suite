/**
 * Does a logcat dump show a crash or an ANR of one package? Patterns are the stock Android ones. The Artefact patterns
 * are checked against the healthy-app logs of the discovery run (docs/evidence/p3-af-smoke.md) before the smoke relies
 * on them.
 */
export interface LogVerdict {
  readonly crash: boolean;
  readonly anr: boolean;
  /** The matching lines, for the evidence. Package names and log text only. */
  readonly lines: readonly string[];
}

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function classifyLogcat(log: string, appPackage: string): LogVerdict {
  const pkg = escape(appPackage);
  const lines = log.split(/\r?\n/);
  const hits: string[] = [];
  let crash = false;
  let anr = false;
  const crashLine = new RegExp(`(Process: ${pkg}(,|\\s|$))|(>>> ${pkg} <<<)|(am_crash.*\\b${pkg}\\b)`);
  const anrLine = new RegExp(`(ANR in ${pkg}\\b)|(am_anr.*\\b${pkg}\\b)`);
  lines.forEach((line, index) => {
    if (crashLine.test(line)) {
      // "Process: <pkg>" only counts under a FATAL EXCEPTION header, which sits just above it.
      const fatal = /Process: /.test(line)
        ? lines.slice(Math.max(0, index - 3), index).some((l) => /FATAL EXCEPTION/.test(l))
        : true;
      if (fatal) {
        crash = true;
        hits.push(line.trim());
      }
    }
    if (anrLine.test(line)) {
      anr = true;
      hits.push(line.trim());
    }
  });
  return { crash, anr, lines: hits };
}
