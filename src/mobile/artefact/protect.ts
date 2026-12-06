import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Box, boxOf, type ParentPick, smallestClickableContaining } from "./name-pick.js";
import { parseNodes, type UiNode } from "./nodes.js";
import { rawTags } from "./tools-tabs.js";

/**
 * Pure helpers for P3-AF-LEAK-001 (tests/lane-artefact/lane3/leak.spec.ts and protect-support.ts). The case types a per-run
 * password that must never reach a log, a note, a dump or an uploaded file. Every text the case writes goes through
 * `scrubSecret` first, and the password is typed with keycodes, so no Appium request and no adb command line carries its
 * characters (the leak spec explains the residual risks). Pure functions over a page source or bytes; no device here.
 */

/** The probe password: 9 random bytes as 18 lowercase hex characters (printable ASCII, inside the app's 6 to 128 range). */
export function newProbePassword(source: (size: number) => Buffer = randomBytes): string {
  const value = source(9).toString("hex");
  if (!/^[0-9a-f]{18}$/.test(value)) throw new Error("protect probe: the generated password has an unexpected shape");
  return value;
}

/** `text` with every occurrence of `secret` replaced by "***". An empty secret is refused, since nothing would be scrubbed. */
export function scrubSecret(text: string, secret: string): string {
  if (secret.length === 0) throw new Error("protect probe: an empty secret cannot be scrubbed");
  return text.split(secret).join("***");
}

/**
 * Writes `text` to `dir/file` with every occurrence of `secret` replaced, and returns how many were replaced. The writer is
 * injected by the unit tests. A scrubbed text that still holds the secret is refused and nothing is written.
 */
export function saveSafe(
  dir: string,
  file: string,
  text: string,
  secret: string,
  write: (path: string, data: string) => void = (path, data) => {
    writeFileSync(path, data, "utf8");
  },
): number {
  const out = scrubSecret(text, secret);
  if (out.includes(secret)) throw new Error("protect probe: the secret survived scrubbing");
  const replaced = text.split(secret).length - 1;
  write(join(dir, file), out);
  return replaced;
}

/** A note writer: every line is scrubbed before it reaches the notes file or the console. */
export function scrubbedNote(note: (line: string) => void, secret: string): (line: string) => void {
  return (line) => {
    note(scrubSecret(line, secret));
  };
}

/** How many times `secret` occurs in the bytes of a file. A count only, never a position, for the Appium log check. */
export function countSecret(bytes: Buffer, secret: string): number {
  const needle = Buffer.from(secret, "utf8");
  if (needle.length === 0) throw new Error("protect probe: an empty secret cannot be counted");
  let count = 0;
  for (let at = bytes.indexOf(needle); at !== -1; at = bytes.indexOf(needle, at + needle.length)) count += 1;
  return count;
}

/** What is recorded about one app cache file: its first eight bytes (non-printable escaped) and whether the literal bytes occur. */
export interface PdfFacts {
  readonly head8: string;
  readonly encryptKey: boolean;
  readonly pdfMagic: boolean;
  readonly sentinel: boolean;
}

export function pdfFacts(bytes: Buffer, sentinel: string): PdfFacts {
  const head8 = [...bytes.subarray(0, 8)]
    .map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : `\\x${b.toString(16).padStart(2, "0")}`))
    .join("");
  return {
    head8,
    encryptKey: bytes.indexOf("/Encrypt") !== -1,
    pdfMagic: bytes.indexOf("%PDF") !== -1,
    sentinel: bytes.indexOf(sentinel) !== -1,
  };
}

/** The run prefix of this probe's files (`p3af-<run id>-<case>-`), checked before any name is removed. */
const QA_PREFIX = /^p3af-[A-Za-z0-9]+-[a-z0-9-]+-$/;
/** Plain names only (MediaStore's clash suffix and the app's `_protected` suffix included), so a name is quoted without escapes. */
const PLAIN_NAME = /^[A-Za-z0-9_. ()-]+$/;

/**
 * The names that start with the probe prefix: `owned` when the name is plain (safe to remove by name), `refused` when it
 * starts with the prefix but is not plain (reported, never removed). Throws when the prefix is not a QA prefix.
 */
export function ownedByPrefix(names: readonly string[], prefix: string): { owned: string[]; refused: string[] } {
  if (!QA_PREFIX.test(prefix)) throw new Error("protect probe: the prefix is not a QA prefix");
  const owned: string[] = [];
  const refused: string[] = [];
  for (const name of names) {
    if (!name.startsWith(prefix)) continue;
    if (PLAIN_NAME.test(name)) owned.push(name);
    else refused.push(name);
  }
  return { owned, refused };
}

/** A window on the bounds top: `minTop` inclusive, `maxTop` exclusive. Either side may be open. */
export interface TopWindow {
  readonly minTop?: number | undefined;
  readonly maxTop?: number | undefined;
}

function topOf(node: UiNode): number | undefined {
  return boxOf(node.bounds)?.top;
}

function inWindow(top: number, window: TopWindow): boolean {
  return (window.minTop === undefined || top >= window.minTop) && (window.maxTop === undefined || top < window.maxTop);
}

export type LabelPick =
  | {
      readonly kind: "one";
      readonly box: Box;
      readonly bounds: string;
      readonly selected: boolean;
      readonly enabled: boolean;
    }
  | { readonly kind: "none" }
  | { readonly kind: "ambiguous"; readonly count: number };

/**
 * The one TextView whose exact text is `label` inside `window`, and the smallest clickable node that contains it (the shared
 * containment of clickableParentOfText). For a label that occurs more than once on a screen (the tab "Set password" and the
 * action "Set password" on the round-4 dump): the window tells them apart. Anything but one text and one container is a
 * result to record, never a tap. `selected` and `enabled` are read from the container's own attributes in the dump.
 */
export function labelledClickable(xml: string, label: string, window: TopWindow): LabelPick {
  const nodes = parseNodes(xml);
  const texts = nodes.filter((n) => {
    const top = topOf(n);
    return /TextView$/.test(n.cls) && n.text === label && top !== undefined && inWindow(top, window);
  });
  if (texts.length === 0) return { kind: "none" };
  if (texts.length > 1) return { kind: "ambiguous", count: texts.length };
  const text = texts[0];
  if (text === undefined) return { kind: "none" };
  const pick: ParentPick = smallestClickableContaining(nodes, text);
  if (pick.kind === "none") return { kind: "none" };
  if (pick.kind === "ambiguous") return { kind: "ambiguous", count: pick.count };
  const tag = rawTags(xml).find((t) => t.attrs["clickable"] === "true" && t.attrs["bounds"] === pick.parent.bounds);
  return {
    kind: "one",
    box: pick.box,
    bounds: pick.parent.bounds,
    selected: tag?.attrs["selected"] === "true",
    enabled: tag?.attrs["enabled"] === "true",
  };
}

/**
 * One EditText as the dump gives it. `instance` is its index among every android.widget.EditText in document order: the
 * UiAutomator2 instance that selects it. The round-4 dump has no hint, so a field is named by its position only. The text
 * length is recorded, never the text.
 */
export interface EditField {
  readonly instance: number;
  readonly selector: string;
  readonly password: boolean;
  readonly enabled: boolean;
  readonly textLength: number;
  readonly hint: string | undefined;
  readonly desc: string;
  readonly bounds: string;
  readonly box: Box;
}

/** Every EditText with bounds, sorted by top (the first field is the topmost). */
export function editFieldsByTop(xml: string): EditField[] {
  const out: EditField[] = [];
  rawTags(xml)
    .filter((t) => t.cls === "android.widget.EditText")
    .forEach((t, instance) => {
      const box = boxOf(t.attrs["bounds"] ?? "");
      if (box === undefined) return;
      out.push({
        instance,
        selector: `android=new UiSelector().className("android.widget.EditText").instance(${String(instance)})`,
        password: t.attrs["password"] === "true",
        enabled: t.attrs["enabled"] === "true",
        textLength: (t.attrs["text"] ?? "").length,
        hint: t.attrs["hint"],
        desc: t.attrs["content-desc"] ?? "",
        bounds: t.attrs["bounds"] ?? "",
        box,
      });
    });
  return out.sort((a, b) => a.box.top - b.box.top);
}

/** The exact text of the protected prompt's submit TextView (round-4/5 dumps: the "OK" beside "Cancel"). */
export const PROMPT_SUBMIT_LABEL = "OK";

/**
 * The submit button of the protected prompt, from the same dump that was taken after typing: the clickable ancestor of the one
 * TextView whose exact text is "OK", with its text below the password field's bottom edge. The prompt's "Cancel" is never a
 * candidate, because only the "OK" text is looked for. Anything but one text and one enabled container is a result to record
 * and not tap (labelledClickable's rule).
 */
export function promptSubmit(xml: string, belowY: number): LabelPick {
  return labelledClickable(xml, PROMPT_SUBMIT_LABEL, { minTop: belowY });
}

/** A file the print left in the app cache: `out-<nanotime>.<ext>`. Only these names are listed, recorded or removed. */
export const OUT_NAME = /^out-\d+\.[a-z]+$/;

/** The cache facts of one out-* file: its name, size and what pdfFacts reads from its bytes. */
export interface CopyFacts extends PdfFacts {
  readonly name: string;
  readonly size: number;
}

/**
 * The copies that open without the password: a PDF (`%PDF` present) with no `/Encrypt`. The sentinel is recorded in each
 * copy's facts and reported with it, but it is not needed to count a copy: a file without `/Encrypt` opens without a password.
 */
export function leakedCopies(copies: readonly CopyFacts[]): CopyFacts[] {
  return copies.filter((copy) => copy.pdfMagic && !copy.encryptKey);
}

/** One line for a copy: name, size, literal /Encrypt and sentinel. Names and sizes only, never bytes. */
export function describeCopy(copy: CopyFacts): string {
  return `${copy.name} (${String(copy.size)} bytes, literal /Encrypt ${copy.encryptKey ? "found" : "not found"}, sentinel ${copy.sentinel ? "found" : "not found"})`;
}

/** The sole file names a cache removal may take: out-* names only, plain characters, never a path. */
export function removableOutNames(names: readonly string[]): string[] {
  for (const name of names) {
    if (!OUT_NAME.test(name)) throw new Error("protect: refusing to remove a cache file that is not an out-* name");
  }
  return [...names];
}

/** The app's busy text while a protected copy is written (strings.xml, msg_busy_setting_password). */
export const BUSY_SETTING_PASSWORD = "Setting password…";

/** True while the busy text is a TextView on the screen. */
export function busyShown(xml: string): boolean {
  return parseNodes(xml).some((n) => n.text === BUSY_SETTING_PASSWORD);
}
