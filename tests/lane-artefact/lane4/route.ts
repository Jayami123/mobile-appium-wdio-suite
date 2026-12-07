// Lane 4 shared helpers (permanent). Used by the case specs and by the discovery specs under disc/.
import { browser } from "@wdio/globals";
import {
  clickableParentOfText,
  describeParent,
  pickNamedNode,
  describePick,
} from "../../../src/mobile/artefact/name-pick.js";
import { pidOf } from "../../../src/mobile/artefact/process-death.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { shell } from "../../../src/oracles/adb.js";
import { ARTEFACT, shq } from "./support.js";
import { tapBox } from "../lane3/support.js";

/**
 * Discovery route helpers (round 1, second pass). Every selector here is a label read from the app's own strings
 * (android/app/src/main/res/values/strings.xml) or from a same-step page dump. A label that is not in the dump is a stop
 * with a labelled note: nothing is tapped by guess. Taps are DEVIATIONS (the centre of a picked node's bounds, the same
 * rule as lane 3's tapBox). Waits are bounded and never tap.
 */

/** viewer chrome: the More options button, clickable, in the header band (lane 3, protect-support.ts, HEADER_BOTTOM). */
export const LABEL_MORE_OPTIONS = "More options";
export const HEADER_BOTTOM = 56;
/** strings.xml office_export_pdf (the More menu of a Word document, ViewerSheets.kt:121). */
export const LABEL_EXPORT_PDF = "Export as PDF";
/** strings.xml msg_saved_downloads: "Saved as %1$s in Downloads" (with an optional " (size)" suffix). */
export const SAVED_RE = /Saved as .+ in Downloads/;
/** strings.xml viewer_copy_text: the Copy row of the selection menu (ViewerOverlays.kt:257). */
export const LABEL_COPY_TEXT = "Copy text";

export interface Note {
  (line: string): void;
}

/** Opens the viewer's More options by the proven rule (clickable, in the header band). Returns false when not one node. */
export async function openMoreOptions(viewer: string, note: Note): Promise<boolean> {
  const more = pickNamedNode(viewer, LABEL_MORE_OPTIONS, { clickableOnly: true, band: { maxTop: HEADER_BOTTOM } });
  note(`More options (clickable, top above ${String(HEADER_BOTTOM)}): ${describePick(more)}`);
  if (more.kind !== "one") return false;
  await tapBox(more.box, "More options", note);
  await browser.pause(1500);
  return true;
}

/** Taps the clickable parent of an exact text node in a dump. Returns false (no tap) when there is not exactly one. */
export async function tapExactText(xml: string, text: string, note: Note): Promise<boolean> {
  const pick = clickableParentOfText(xml, text);
  note(`"${text}" (exact text, then clickable parent): ${describeParent(pick)}`);
  if (pick.kind !== "one") return false;
  await tapBox(pick.box, `"${text}"`, note);
  return true;
}

/**
 * A bounded poll with no taps: reads the page source every `stepMs` until `found` matches or `limitMs` passes. Returns the
 * last source and whether it matched. The process death is checked on every step as well.
 */
export async function pollNoTaps(
  found: (xml: string) => boolean,
  limitMs: number,
  stepMs: number,
  note: Note,
): Promise<{ readonly matched: boolean; readonly xml: string; readonly died: boolean; readonly elapsedMs: number }> {
  const started = Date.now();
  for (;;) {
    const xml = await browser.getPageSource();
    const alive = (await pidOf(deviceSh, ARTEFACT)) !== undefined;
    if (found(xml)) return { matched: true, xml, died: !alive, elapsedMs: Date.now() - started };
    if (!alive) {
      note("process not alive during the poll");
      return { matched: false, xml, died: true, elapsedMs: Date.now() - started };
    }
    if (Date.now() - started >= limitMs) return { matched: false, xml, died: false, elapsedMs: Date.now() - started };
    await browser.pause(stepMs);
  }
}

/** The Download files whose names start with `prefix`, as `ls -la` lines (no root needed for /sdcard/Download). */
export async function downloadsWith(prefix: string): Promise<string[]> {
  const out = await shell(`ls -la /sdcard/Download 2>&1 | grep -F ${shq(prefix)} || true`);
  return out.split(/\r?\n/).filter((line) => line.trim() !== "");
}

/** The first eight bytes of a file, as the od output, plus its size: the PDF header check (`%PDF-`). */
export async function headerOf(path: string): Promise<string> {
  return (await shell(`head -c 8 ${shq(path)} | od -c | head -1; stat -c %s ${shq(path)}`)).trim();
}
