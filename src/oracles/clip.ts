import { adb } from "./adb.js";

/**
 * Parses the P3FIX log lines written by the fixture's ClipReaderActivity (fixture-app/). The clip text is never
 * logged, only its length. The three forms are `clip read=null`, `clip extras=null` and `clip sensitive=<bool>`.
 * Reading the flag works only for what the fixture itself can read while it has window focus.
 */

export type ClipLine =
  | { readonly form: "read-null" }
  | { readonly form: "extras-null" }
  | { readonly form: "sensitive"; readonly value: boolean }
  | { readonly form: "length"; readonly length: number };

const LINE = /\bP3FIX\s*:\s*clip (read|extras|sensitive|length)=(\S+)/;

/** Returns the clip lines in log order. Lines that are not clip lines, or have an unexpected value, are skipped. */
export function parseClipLog(logcat: string): readonly ClipLine[] {
  const lines: ClipLine[] = [];
  for (const raw of logcat.split(/\r?\n/)) {
    const match = LINE.exec(raw);
    const key = match?.[1];
    const value = match?.[2];
    if (key === undefined || value === undefined) continue;
    if (key === "read" && value === "null") lines.push({ form: "read-null" });
    else if (key === "extras" && value === "null") lines.push({ form: "extras-null" });
    else if (key === "sensitive" && (value === "true" || value === "false")) {
      lines.push({ form: "sensitive", value: value === "true" });
    } else if (key === "length" && /^\d+$/.test(value)) lines.push({ form: "length", length: Number(value) });
  }
  return lines;
}

export type ClipVerdict =
  | { readonly kind: "sensitive"; readonly value: boolean }
  | { readonly kind: "no-clip" }
  | { readonly kind: "no-extras" }
  | { readonly kind: "no-line" };

/** The verdict from the last flag-bearing line: the latest focus gain is the state to judge. */
export function clipVerdict(lines: readonly ClipLine[]): ClipVerdict {
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i];
    if (line === undefined) continue;
    if (line.form === "sensitive") return { kind: "sensitive", value: line.value };
    if (line.form === "read-null") return { kind: "no-clip" };
    if (line.form === "extras-null") return { kind: "no-extras" };
  }
  return { kind: "no-line" };
}

/** Device call, not covered by unit tests. */
export async function readClipLogcat(): Promise<readonly ClipLine[]> {
  const out = await adb(["logcat", "-d", "-s", "P3FIX:V"]);
  return parseClipLog(out.toString("utf8"));
}
