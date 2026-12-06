import { boxOf, type Box } from "./name-pick.js";
import { parseNodes, type UiNode, nodeName } from "./nodes.js";

/**
 * Helpers for the Tools screen dump (lane 3 discovery, P3-AF-LEAK-001: where is the password flow?). The category tabs are
 * found by layout, not by a list of names: they are the single-word TextViews on the first row under the screen title that
 * has at least two of them. Pure functions over a page source; the spec taps and records.
 */

/** A name that may belong to a password, protection, lock or encryption flow. Searched, never driven. */
const SECURITY_NAME = /password|protect|lock|encrypt/i;

/** Two tops within this many pixels are the same row. */
const SAME_ROW_PX = 3;

/** The names among these that a password, protection, lock or encryption flow might carry. */
export function securityNames(names: readonly string[]): string[] {
  return names.filter((name) => SECURITY_NAME.test(name));
}

/**
 * The category tabs: TextViews whose text is one word, that sit below the title node (exact name `title`), and that share
 * the first row which holds at least two of them. Returned left to right. Empty when there is no title or no such row.
 */
export function categoryTabs(xml: string, title: string): UiNode[] {
  const nodes = parseNodes(xml);
  const heading = nodes.find((n) => nodeName(n) === title);
  const headingBox = heading === undefined ? undefined : boxOf(heading.bounds);
  if (headingBox === undefined) return [];
  const singles: { node: UiNode; top: number; left: number }[] = [];
  for (const node of nodes) {
    if (!/TextView$/.test(node.cls) || node.text.trim() === "" || /\s/.test(node.text.trim())) continue;
    const box = boxOf(node.bounds);
    if (box === undefined || box.top < headingBox.bottom) continue;
    singles.push({ node, top: box.top, left: box.left });
  }
  singles.sort((a, b) => a.top - b.top || a.left - b.left);
  for (const first of singles) {
    const row = singles.filter((s) => Math.abs(s.top - first.top) <= SAME_ROW_PX);
    if (row.length >= 2) return row.sort((a, b) => a.left - b.left).map((s) => s.node);
  }
  return [];
}

/**
 * The largest scrollable node in a page source (the bounds of the biggest `scrollable="true"` element), or undefined. On
 * the Tools dump this is the full-screen root, which is the vertical list; the tab row is a smaller scrollable.
 */
export function largestScrollable(xml: string): Box | undefined {
  let best: Box | undefined;
  let bestArea = 0;
  for (const tag of xml.match(/<[A-Za-z][^>]*>/g) ?? []) {
    if (!/\sscrollable="true"/.test(tag)) continue;
    const bounds = /\sbounds="([^"]*)"/.exec(tag)?.[1];
    const box = bounds === undefined ? undefined : boxOf(bounds);
    if (box === undefined) continue;
    const area = (box.right - box.left) * (box.bottom - box.top);
    if (area > bestArea) {
      best = box;
      bestArea = area;
    }
  }
  return best;
}
