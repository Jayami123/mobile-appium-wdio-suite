import { nodeName, parseNodes } from "./nodes.js";
import { parseBounds } from "./probe-nodes.js";

/**
 * The link policy of P3-AF-PDFACT-001 (docs/plans/2026-12-06-p3-af-lane3.md). The oracle is the engine's own rule: only
 * https, http and mailto may be offered or started, and a URI longer than 2048 characters is refused. The engine's
 * allow-list (links.rs, DOCUMENT_SCHEMES and MAX_DOCUMENT_URL) is the reference; the Kotlin tap handler never reads it,
 * which is what the defect rows show. Pure functions over a page source and a logcat text; the spec does the device I/O.
 */

/** The schemes the engine allows (links.rs, DOCUMENT_SCHEMES). */
export const ALLOWED_SCHEMES: readonly string[] = ["https", "http", "mailto"];

/** The longest URI the engine allows, in characters (links.rs, MAX_DOCUMENT_URL). */
export const MAX_URI_LENGTH = 2048;

/** The scheme of a URI, lower-cased: the text before the first colon when it looks like a scheme; otherwise undefined. */
export function schemeOf(uri: string): string | undefined {
  const match = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(uri);
  return match?.[1]?.toLowerCase();
}

export interface LinkPolicy {
  readonly allowed: boolean;
  readonly reason: string;
}

/** The engine's rule for one URI. A URI of exactly 2048 characters is allowed; 2049 is refused. */
export function policyFor(uri: string): LinkPolicy {
  const scheme = schemeOf(uri);
  if (scheme === undefined) return { allowed: false, reason: "no scheme" };
  if (uri.length > MAX_URI_LENGTH)
    return { allowed: false, reason: `longer than ${String(MAX_URI_LENGTH)} characters` };
  if (!ALLOWED_SCHEMES.includes(scheme)) return { allowed: false, reason: `scheme ${scheme} is not on the allow-list` };
  return { allowed: true, reason: "scheme on the allow-list and length within the cap" };
}

/** What one round saw: whether the confirm dialog was offered, the START lines of the row's scheme, and any crash. */
export interface LinkObservation {
  readonly offered: boolean;
  readonly starts: readonly string[];
  readonly crashed: boolean;
}

/** Which observations a defect row grades. A row with no dialog (tel) does not grade the dialog. */
export interface RefusalGrade {
  readonly offer: boolean;
  readonly crash: boolean;
}

/**
 * The failures of a defect row, as plain sentences: the confirm dialog offered (graded rows only), any START of the row's
 * scheme, and a crash (graded rows only). Empty when the link was refused. The labelled assertion of a known-bug row is
 * built from this list, so the same text goes to the log whether the defect shows or not.
 */
export function refusalFailures(observation: LinkObservation, grade: RefusalGrade): string[] {
  const failures: string[] = [];
  if (grade.offer && observation.offered) failures.push("the confirm dialog was offered");
  if (observation.starts.length > 0) failures.push(`${String(observation.starts.length)} START line(s) for the scheme`);
  if (grade.crash && observation.crashed) failures.push("the app crashed (FATAL EXCEPTION)");
  return failures;
}

/**
 * The logcat lines that start an activity with ACTION_VIEW for this scheme (`dat=<scheme>:`). The START line of
 * ActivityTaskManager is the proof that an intent left the app; its `code` and `cmp` are recorded by the caller, not read here.
 */
export function startLines(log: string, scheme: string): string[] {
  const dat = new RegExp(`\\bdat=${scheme.toLowerCase()}:`, "i");
  return log.split(/\r?\n/).filter((line) => /ActivityTaskManager.*\bSTART\b/.test(line) && dat.test(line));
}

/** Every ActivityTaskManager START line in the log, for the evidence (not graded). */
export function allStartLines(log: string): string[] {
  return log.split(/\r?\n/).filter((line) => /ActivityTaskManager.*\bSTART\b/.test(line));
}

/** The lines that name a file-URI exposure, for the evidence of the file: row. */
export function fileExposureLines(log: string): string[] {
  return log.split(/\r?\n/).filter((line) => /FileUriExposedException/.test(line));
}

/** True when the dump shows the confirm dialog: its title and both buttons' TextViews, each exactly once. */
export function dialogShown(xml: string): boolean {
  const count = (text: string): number =>
    parseNodes(xml).filter((n) => /TextView$/.test(n.cls) && n.text === text).length;
  return count("Open web page") === 1 && count("Cancel") === 1 && count("Open") === 1;
}

/** The header band ends at this y in screen pixels (the viewer's overflow button sits at 8 to 56). */
export const HEADER_BOTTOM = 56;

/**
 * True when the viewer's own chrome is drawn: a clickable "More options" in the header band. The home screen's copy of the
 * same button stays in the tree under the viewer at y 56 to 63, so the band test is what tells them apart.
 */
export function viewerChromeShown(xml: string): boolean {
  return parseNodes(xml).some((n) => {
    const top = parseBounds(n.bounds)?.top ?? Number.POSITIVE_INFINITY;
    return nodeName(n) === "More options" && n.clickable && top < HEADER_BOTTOM;
  });
}
