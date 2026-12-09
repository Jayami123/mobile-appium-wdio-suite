import { boxOf, type Box } from "./name-pick.js";
import { decode } from "./nodes.js";

/**
 * Raw start-tag helpers for the artefact protect steps. Pure functions over a page source: `rawTags` reads the attributes
 * that parseNodes does not keep (password, enabled, hint); `scrollableOver` finds the scroll container for a row.
 */

/** One start tag: its class and its decoded attributes. */
export interface RawNode {
  readonly cls: string;
  readonly attrs: Readonly<Record<string, string>>;
}

/** Every start tag in the page source, in document order, with its attributes decoded. */
export function rawTags(xml: string): RawNode[] {
  const tags: RawNode[] = [];
  for (const match of xml.matchAll(/<([A-Za-z_][\w.$]*)\s([^>]*?)\/?>/g)) {
    const attrs: Record<string, string> = {};
    for (const attr of (match[2] ?? "").matchAll(/([\w-]+)="([^"]*)"/g)) attrs[attr[1] ?? ""] = decode(attr[2] ?? "");
    tags.push({ cls: match[1] ?? "", attrs });
  }
  return tags;
}

function area(box: Box): number {
  return (box.right - box.left) * (box.bottom - box.top);
}

function overlaps(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/**
 * The scroll container for a list of rows: the largest node with scrollable="true" whose bounds overlap `rows` (the box of a
 * menu row the spec has already found). Undefined when no scrollable node overlaps it, so the spec never scrolls a guess.
 */
export function scrollableOver(xml: string, rows: Box): Box | undefined {
  let best: Box | undefined;
  let bestArea = 0;
  for (const tag of rawTags(xml)) {
    if (tag.attrs["scrollable"] !== "true") continue;
    const box = boxOf(tag.attrs["bounds"] ?? "");
    if (box === undefined || !overlaps(box, rows)) continue;
    if (area(box) > bestArea) {
      best = box;
      bestArea = area(box);
    }
  }
  return best;
}
