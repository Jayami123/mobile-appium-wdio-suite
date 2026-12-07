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
  /** A typed shape: the sender writes the Bitwarden parcel with its fields (round 2). */
  readonly shape?: SenderShape;
}

export type SenderShapeName = "passwordless" | "save-login" | "selection";

export interface SenderShape {
  readonly name: SenderShapeName;
  /** passwordless: loginRequestId, userId. save-login: username, password, uri. selection: framework, type, uri. */
  readonly fields: readonly string[];
}

/** The field count and the enum words each shape accepts (the Bitwarden enum names, AutofillSelectionData.kt). */
const SHAPE_FIELDS: Record<SenderShapeName, number> = { passwordless: 2, "save-login": 3, selection: 3 };
const FRAMEWORKS = ["ACCESSIBILITY", "AUTOFILL"];
const SELECTION_TYPES = ["CARD", "LOGIN", "IDENTITY"];
const MAX_FIELD = 1024;

/** Checks a shape before it reaches the device: a known name, the right field count, enum names, and short values. */
export function validateShape(shape: SenderShape): void {
  // A name outside the table is refused before the table is indexed (the check is on the key, not the value).
  if (!(shape.name in SHAPE_FIELDS)) throw new Error("sender: unknown shape");
  const count = SHAPE_FIELDS[shape.name];
  if (shape.fields.length !== count) throw new Error(`sender: ${shape.name} needs ${String(count)} fields`);
  shape.fields.forEach((value, i) => {
    if (value.length > MAX_FIELD) throw new Error(`sender: shape field ${String(i)} is too long`);
  });
  if (shape.name === "selection") {
    if (!FRAMEWORKS.includes(shape.fields[0] ?? "")) throw new Error("sender: framework is not a Bitwarden name");
    if (!SELECTION_TYPES.includes(shape.fields[1] ?? "")) throw new Error("sender: type is not a Bitwarden name");
  }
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
    // -W waits for the start and prints "Status: ok" only when the activity started (assertStarted in lane3/support.ts).
    "-W",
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
  if (spec.shape !== undefined) {
    validateShape(spec.shape);
    parts.push("--es", "p3.shape", shQuote(spec.shape.name));
    spec.shape.fields.forEach((value, i) => {
      parts.push("--es", `p3.f${String(i)}`, shQuote(value));
    });
  }
  return parts.join(" ");
}

/**
 * The start verdict of an `am start -W` output: undefined when the activity started ("Status: ok"), otherwise the first
 * non-empty line as a short reason. A missing class or package prints an Error line instead, so it is never a probe result.
 */
export function startFailure(output: string): string | undefined {
  if (/^Status: ok\s*$/m.test(output)) return undefined;
  const first = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line !== "");
  return first === undefined ? "no output" : first.slice(0, 160);
}

export type SenderOutcome =
  "started" | "ActivityNotFoundException" | "SecurityException" | "bad-component" | "no-component" | "bad-shape";

export interface SenderReport {
  readonly uid?: number;
  readonly component?: string;
  /** Key names in the order sent, for the record. Values are never in the log. */
  readonly extraKeys: readonly string[];
  readonly extraLengths: readonly number[];
  /** The shape name and its field lengths (never the values). */
  readonly shape?: { readonly name: string; readonly lengths: readonly number[] };
  readonly outcome?: SenderOutcome;
  readonly result?: { readonly code: number; readonly data: boolean };
}

const UID =
  /\bP3FIX\s*:\s*sender uid=(\d+) component=(\S+) action=\S+ data_scheme=\S+ data_len=\d+ extras=(\S*) lengths=(\S*)/;
const SHAPE = /\bP3FIX\s*:\s*sender shape=(\S+) lengths=(\S*)/;
const OUTCOME = /\bP3FIX\s*:\s*sender outcome=(\S+)/;
const RESULT = /\bP3FIX\s*:\s*sender result code=(-?\d+) data=(true|false)/;

const OUTCOMES: readonly SenderOutcome[] = [
  "started",
  "ActivityNotFoundException",
  "SecurityException",
  "bad-component",
  "no-component",
  "bad-shape",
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
  let shape: { name: string; lengths: number[] } | undefined;
  for (const line of logcat.split(/\r?\n/)) {
    const u = UID.exec(line);
    if (u !== null) {
      uid = Number(u[1]);
      component = u[2];
      extraKeys = list(u[3] ?? "");
      extraLengths = list(u[4] ?? "").map(Number);
      continue;
    }
    const s = SHAPE.exec(line);
    if (s !== null) {
      shape = { name: s[1] ?? "", lengths: list(s[2] ?? "").map(Number) };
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
    ...(shape === undefined ? {} : { shape }),
    ...(outcome === undefined ? {} : { outcome }),
    ...(result === undefined ? {} : { result }),
  };
}
