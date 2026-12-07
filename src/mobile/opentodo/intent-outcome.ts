/**
 * Parser for the `P3FIX` outcome lines written by fixture-app/src/com/p3fixture/IntentSenderActivity.java, and for the system
 * lines that show whether a call was refused. Pure, so the verdict logic runs without a device. The sender never logs a
 * value, only its length, and this parser never returns one.
 */

export type SenderResult = "sent" | "started" | "security" | "notfound" | "bad-args" | "bad-kind" | `error:${string}`;

export interface SenderOutcome {
  readonly kind: string;
  readonly target: string;
  /** Empty when the sender had no action. */
  readonly action: string;
  readonly result: SenderResult;
  /** The sender's own uid (Process.myUid), the proof that the call was not made as root. */
  readonly uid: number;
  readonly valueLength: number;
}

// `action=` may be empty (a broadcast with no action), so the value is `\S*`.
const LINE = /outcome kind=(\S+) target=(\S+) action=(\S*) result=(\S+) uid=(\d+) value_len=(\d+)/;

/** Every outcome line in a logcat text (`logcat -d -s P3FIX:V`), in order. Other lines are ignored. */
export function parseSenderOutcomes(logcat: string): SenderOutcome[] {
  const out: SenderOutcome[] = [];
  for (const line of logcat.split(/\r?\n/)) {
    if (!line.includes("P3FIX")) continue;
    const m = LINE.exec(line);
    if (m === null) continue;
    const [, kind, target, action, result, uid, valueLength] = m;
    if (kind === undefined || target === undefined || action === undefined || result === undefined) continue;
    out.push({
      kind,
      target,
      action,
      result: result as SenderResult,
      uid: Number(uid),
      valueLength: Number(valueLength),
    });
  }
  return out;
}

/**
 * System lines that show a receiver or activity refused the call (ActivityManager and BroadcastQueue wording on API 34):
 * "Permission Denial", "not exported" and "requires ... permission". Returns the matching lines, trimmed.
 */
export function denialLines(logcat: string, component: string): string[] {
  return logcat
    .split(/\r?\n/)
    .filter(
      (l) =>
        l.includes(component) && /Permission Denial|not exported|SecurityException|Unable to start receiver/i.test(l),
    )
    .map((l) => l.trim());
}

/** The START and dispatch lines for a component (ActivityTaskManager and BroadcastQueue), trimmed. */
export function dispatchLines(logcat: string, component: string): string[] {
  return logcat
    .split(/\r?\n/)
    .filter((l) => l.includes(component) && /ActivityTaskManager|BroadcastQueue|ActivityManager/.test(l))
    .map((l) => l.trim());
}

/**
 * The verdict for one forged intent against a component that must not accept it.
 * - `refused`: the call was refused by the system (security or not found) or a denial line names the component.
 * - `effect`: the call was sent or started and an effect was seen (an alarm, a notification or the activity record).
 * - `no-effect`: the call was sent or started, no denial and no effect. Recorded, not a pass by itself.
 * - `unknown`: no outcome line from the sender. A missing outcome is never a pass.
 */
export function refusalVerdict(
  outcome: SenderOutcome | undefined,
  effectSeen: boolean,
  denied: boolean,
): "refused" | "effect" | "no-effect" | "unknown" {
  if (outcome === undefined) return "unknown";
  if (outcome.result === "security" || outcome.result === "notfound") return "refused";
  if (outcome.result === "sent" || outcome.result === "started") {
    if (effectSeen) return "effect";
    return denied ? "refused" : "no-effect";
  }
  return "unknown";
}
