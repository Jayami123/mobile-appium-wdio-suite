import { boxOf, type Box } from "./name-pick.js";
import { decode, nodeName, parseNodes, type UiNode } from "./nodes.js";

/**
 * Helpers for the viewer's overflow menu and for the screen that Set password opens (lane 3 discovery, P3-AF-LEAK-001).
 * Pure functions over a page source; the spec scrolls, taps and records. Attribute values are read from the raw tags here,
 * for the flags parseNodes does not keep (password, enabled, hint); names and bounds come from the same tags.
 */

/** Two tops within this many pixels are the same row. */
const SAME_ROW_PX = 3;
const EDITABLE = /EditText|TextField/;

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

/** The single-word TextViews that share the first row (at least two of them) below `belowY`, left to right. */
function singleWordRow(nodes: UiNode[], belowY: number): UiNode[] {
  const singles: { node: UiNode; top: number; left: number }[] = [];
  for (const node of nodes) {
    if (!/TextView$/.test(node.cls) || node.text.trim() === "" || /\s/.test(node.text.trim())) continue;
    const box = boxOf(node.bounds);
    if (box === undefined || box.top < belowY) continue;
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
 * The category tabs: the single-word TextViews on the first row of at least two, below the screen title `title`. With no
 * title (the set-password screen's title is not known yet) the first such row anywhere on the screen is returned: a candidate,
 * to be read by a person, not a proven tab bar. Empty when nothing matches.
 */
export function categoryTabs(xml: string, title: string | undefined): UiNode[] {
  const nodes = parseNodes(xml);
  if (title === undefined) return singleWordRow(nodes, 0);
  const heading = nodes.find((n) => nodeName(n) === title);
  const headingBox = heading === undefined ? undefined : boxOf(heading.bounds);
  if (headingBox === undefined) return [];
  return singleWordRow(nodes, headingBox.bottom);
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

/** One editable field as the dump gives it. `hint` is undefined when the dump has no hint attribute (it usually does not). */
export interface FieldRecord {
  readonly cls: string;
  readonly text: string;
  readonly desc: string;
  readonly hint: string | undefined;
  readonly password: boolean;
  readonly enabled: boolean;
  readonly bounds: string;
}

/** Every editable field (EditText or TextField class) on the screen, in document order. */
export function editFieldRecords(xml: string): FieldRecord[] {
  return rawTags(xml)
    .filter((t) => EDITABLE.test(t.cls) && t.attrs["bounds"] !== undefined)
    .map((t) => ({
      cls: t.cls,
      text: t.attrs["text"] ?? "",
      desc: t.attrs["content-desc"] ?? "",
      hint: t.attrs["hint"],
      password: t.attrs["password"] === "true",
      enabled: t.attrs["enabled"] === "true",
      bounds: t.attrs["bounds"] ?? "",
    }));
}

/** A clickable node: its accessible name (description, else text; may be empty), class, enabled flag and box. */
export interface ClickRecord {
  readonly cls: string;
  readonly name: string;
  readonly enabled: boolean;
  readonly bounds: string;
  readonly box: Box;
}

/** Every clickable node with bounds, in document order. */
export function clickableRecords(xml: string): ClickRecord[] {
  const out: ClickRecord[] = [];
  for (const t of rawTags(xml)) {
    if (t.attrs["clickable"] !== "true") continue;
    const bounds = t.attrs["bounds"] ?? "";
    const box = boxOf(bounds);
    if (box === undefined) continue;
    const desc = (t.attrs["content-desc"] ?? "").trim();
    const name = desc !== "" ? desc : (t.attrs["text"] ?? "").trim();
    out.push({ cls: t.cls, name, enabled: t.attrs["enabled"] === "true", bounds, box });
  }
  return out;
}

/**
 * Candidates for the visibility toggle: clickable, non-field nodes whose box overlaps an editable field's box. A candidate
 * list, not a proven control; the spec records the names and bounds and does not tap them.
 */
export function toggleCandidates(xml: string): ClickRecord[] {
  const fields = editFieldRecords(xml).flatMap((f) => {
    const box = boxOf(f.bounds);
    return box === undefined ? [] : [box];
  });
  return clickableRecords(xml).filter((c) => !EDITABLE.test(c.cls) && fields.some((f) => overlaps(f, c.box)));
}

/**
 * The action pill, as a candidate: the first clickable, named, non-field node whose top lies at or below the lowest field's
 * bottom edge. Heuristic (no proof of its role); the spec logs its name and enabled flag and says so. Undefined when no
 * field or no such node exists.
 */
export function actionPill(xml: string): ClickRecord | undefined {
  const boxes = editFieldRecords(xml).flatMap((f) => {
    const box = boxOf(f.bounds);
    return box === undefined ? [] : [box];
  });
  if (boxes.length === 0) return undefined;
  const lowest = Math.max(...boxes.map((b) => b.bottom));
  return clickableRecords(xml).find((c) => c.name !== "" && !EDITABLE.test(c.cls) && c.box.top >= lowest);
}
