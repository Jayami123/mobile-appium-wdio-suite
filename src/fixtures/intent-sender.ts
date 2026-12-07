/**
 * Argument builder and log parser for the fixture's IntentSenderActivity (fixture-app/src/com/p3fixture/IntentSenderActivity.java).
 * The sender is a test fixture built from this repo's own source. It fires an intent from its own uid, so the target sees a
 * third-party caller and not the adb shell (see the Java header). The builder validates every value before it reaches the
 * device shell; the parser reads the P3FIX sender lines and never sees an extra's value (the sender logs lengths only).
 */

export const SENDER_ACTIVITY = "com.p3fixture.IntentSenderActivity";
const MAX_PAIRS = 8;
const MAX_VALUE = 4096;
const MAX_DATA = 2048;

const COMPONENT = /^[A-Za-z][A-Za-z0-9_.]*\/[A-Za-z0-9_.$]+$/;
const ACTION = /^[A-Za-z][A-Za-z0-9_.]*$/;
const KEY = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;

export interface SenderExtra {
  readonly key: string;
  readonly value: string;
}

export interface SenderSpec {
  /** Flattened target component, pkg/class. */
  readonly component: string;
  readonly action?: string;
  /** Data URI as one string. Never logged in full by the sender. */
  readonly data?: string;
  /** Start the target with startActivityForResult and log the result code. */
  readonly forResult?: boolean;
  /** String extras, at most eight. Keys are the target's own key names. */
  readonly extras?: readonly SenderExtra[];
}

/** POSIX single-quote escaping for the device shell (adb shell joins its arguments into one command line). */
export function shQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * The `am start` command line for the sender. `senderPackage` is the fixture's own package id (FIXTURE_PACKAGES.sender).
 * Throws on any value that does not match its pattern, so no caller can smuggle a shell token through the builder.
 */
export function buildSenderCommand(senderPackage: string, spec: SenderSpec): string {
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(senderPackage)) throw new Error("sender: bad package id");
  if (!COMPONENT.test(spec.component)) throw new Error("sender: component must look like pkg/.Class");
  const parts = [
    "am",
    "start",
    "-n",
    shQuote(`${senderPackage}/${SENDER_ACTIVITY}`),
    "--es",
    "p3.component",
    shQuote(spec.component),
  ];
  if (spec.action !== undefined) {
    if (!ACTION.test(spec.action)) throw new Error("sender: action has characters outside the pattern");
    parts.push("--es", "p3.action", shQuote(spec.action));
  }
  if (spec.data !== undefined) {
    if (spec.data.length === 0 || spec.data.length > MAX_DATA) throw new Error("sender: data length out of range");
    parts.push("--es", "p3.data", shQuote(spec.data));
  }
  if (spec.forResult === true) parts.push("--es", "p3.result", "1");
  const extras = spec.extras ?? [];
  if (extras.length > MAX_PAIRS) throw new Error(`sender: at most ${String(MAX_PAIRS)} extras`);
  extras.forEach((extra, i) => {
    if (!KEY.test(extra.key)) throw new Error(`sender: extra ${String(i)} key is not a valid name`);
    if (extra.value.length > MAX_VALUE) throw new Error(`sender: extra ${String(i)} value is too long`);
    parts.push("--es", `p3.k${String(i)}`, shQuote(extra.key), "--es", `p3.v${String(i)}`, shQuote(extra.value));
  });
  return parts.join(" ");
}

export type SenderOutcome =
  "started" | "ActivityNotFoundException" | "SecurityException" | "bad-component" | "no-component";

export interface SenderReport {
  readonly uid?: number;
  readonly component?: string;
  /** Key names in the order sent, for the record. Values are never in the log. */
  readonly extraKeys: readonly string[];
  readonly extraLengths: readonly number[];
  readonly outcome?: SenderOutcome;
  readonly result?: { readonly code: number; readonly data: boolean };
}

const UID =
  /\bP3FIX\s*:\s*sender uid=(\d+) component=(\S+) action=\S+ data_scheme=\S+ data_len=\d+ extras=(\S*) lengths=(\S*)/;
const OUTCOME = /\bP3FIX\s*:\s*sender outcome=(\S+)/;
const RESULT = /\bP3FIX\s*:\s*sender result code=(-?\d+) data=(true|false)/;

const OUTCOMES: readonly SenderOutcome[] = [
  "started",
  "ActivityNotFoundException",
  "SecurityException",
  "bad-component",
  "no-component",
];

function list(text: string): string[] {
  return text === "" ? [] : text.split(",");
}

/** Reads the sender's own log lines, in order. The last outcome and result win; unknown outcome words are ignored. */
export function parseSenderLog(logcat: string): SenderReport {
  let uid: number | undefined;
  let component: string | undefined;
  let extraKeys: string[] = [];
  let extraLengths: number[] = [];
  let outcome: SenderOutcome | undefined;
  let result: { code: number; data: boolean } | undefined;
  for (const line of logcat.split(/\r?\n/)) {
    const u = UID.exec(line);
    if (u !== null) {
      uid = Number(u[1]);
      component = u[2];
      extraKeys = list(u[3] ?? "");
      extraLengths = list(u[4] ?? "").map(Number);
      continue;
    }
    const o = OUTCOME.exec(line);
    if (o !== null) {
      const word = o[1];
      if (OUTCOMES.some((known) => known === word)) outcome = word as SenderOutcome;
      continue;
    }
    const r = RESULT.exec(line);
    if (r !== null) result = { code: Number(r[1]), data: r[2] === "true" };
  }
  return {
    ...(uid === undefined ? {} : { uid }),
    ...(component === undefined ? {} : { component }),
    extraKeys,
    extraLengths,
    ...(outcome === undefined ? {} : { outcome }),
    ...(result === undefined ? {} : { result }),
  };
}
