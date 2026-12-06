import { classifyDeath, diedFromLog, lmkdKillOf } from "./death.js";
import { classifyLogcat } from "./logcat.js";

/**
 * The labelled assertion of P3-AF-BUG-001, as a pure function: did the app survive opening the file? The known-bug test
 * throws when this returns a reason; `expectDefect` then passes because the bug IS observed, and fails (`DefectGone`) when
 * this returns undefined (process alive and no lmkd kill), which is the inversion the owner required. Guard classifier:
 * a doubt is a failure to survive (an unreadable process state counts as not alive).
 */
export interface SurvivalInput {
  /** The wait for the outcome ended because the process was gone. */
  readonly outcomeDied: boolean;
  /** The process exists now. */
  readonly alive: boolean;
  /** Main log plus the crash and events buffers. */
  readonly log: string;
  readonly appPackage: string;
  /** The pids the app had while the file was opening (an lmkd `killinfo` names the pid, not the package). */
  readonly pids: readonly number[];
}

/** Undefined when the app survived with no kill, crash or ANR in the log; otherwise the first reason. */
export function survivalFailure(input: SurvivalInput): string | undefined {
  if (input.outcomeDied) return "the app process died while the file was opening";
  if (!input.alive) return "the app process is not alive";
  if (lmkdKillOf(input.log, input.pids)) return "lmkd killed the app (killinfo for its pid)";
  const death = classifyDeath(input.log, input.appPackage);
  if (diedFromLog(death)) return `the log names a process death: ${death.lines.join(" | ")}`;
  const crash = classifyLogcat(input.log, input.appPackage);
  if (crash.crash || crash.anr) return `crash or ANR in the log: ${crash.lines.join(" | ")}`;
  return undefined;
}
