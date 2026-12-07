/**
 * Parser for the `P3FIX` outcome lines written by fixture-app/src/com/p3fixture/IntentSenderActivity.java. Pure, so the
 * verdict logic runs without a device. The sender never logs a value, only its length, and this parser never returns one.
 */

export type SenderResult = "sent" | "started" | "security" | "notfound" | "bad-args" | "bad-kind" | `error:${string}`;

export interface SenderOutcome {
  readonly kind: string;
  readonly target: string;
  readonly action: string;
  readonly result: SenderResult;
  /** The sender's own uid (Process.myUid), the proof that the call was not made as root. */
  readonly uid: number;
  readonly valueLength: number;
}

const LINE = /outcome kind=(\S+) target=(\S+) action=(\S+) result=(\S+) uid=(\d+) value_len=(\d+)/;

/** Every outcome line in a logcat text, in order. Lines of other tags and other text are ignored. */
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
      action: action === "null" ? "" : action,
      result: result as SenderResult,
      uid: Number(uid),
      valueLength: Number(valueLength),
    });
  }
  return out;
}

/**
 * The verdict for one forged intent against a component that must not accept it. `protected` when the sender's call was
 * refused by the system (security) or it was sent but the target left no effect (see `effectSeen`). `unknown` when the
 * sender did not run at all: a missing outcome line is never a pass.
 */
export function refusalVerdict(
  outcome: SenderOutcome | undefined,
  effectSeen: boolean,
): "protected" | "effect" | "unknown" {
  if (outcome === undefined) return "unknown";
  if (outcome.result === "security" || outcome.result === "notfound") return "protected";
  if (outcome.result === "sent" || outcome.result === "started") return effectSeen ? "effect" : "protected";
  return "unknown";
}
