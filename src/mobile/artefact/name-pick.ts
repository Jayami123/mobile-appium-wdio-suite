import { nodeName, parseNodes, type UiNode } from "./nodes.js";
import { parseBounds } from "./probe-nodes.js";

/**
 * Picks one node by its exact accessible name when the name exists more than once on the same screen (lane 3 discovery,
 * P3-AF-LEAK-001). The viewer and the home screen both keep a "More options" button, and the home copy stays in the tree
 * under the viewer, so "the first match" is the wrong one. Pure functions over a page source; the caller taps the result,
 * and any answer other than exactly one node is recorded and not tapped.
 */

/** A band of screen y (bounds top): `minTop` inclusive, `maxTop` exclusive. Either side may be open. */
export interface TopBand {
  readonly minTop?: number;
  readonly maxTop?: number;
}

export interface PickOptions {
  /** Only nodes flagged clickable count. */
  readonly clickableOnly?: boolean;
  /** Only nodes whose bounds top lies in this band count. */
  readonly band?: TopBand;
}

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export type NamePick =
  | { readonly kind: "one"; readonly node: UiNode; readonly box: Box }
  | { readonly kind: "none" }
  | { readonly kind: "ambiguous"; readonly count: number };

/** "[l,t][r,b]" to a Box, or undefined for any other string. */
export function boxOf(bounds: string): Box | undefined {
  const parsed = parseBounds(bounds);
  return parsed === undefined
    ? undefined
    : { left: parsed.left, top: parsed.top, right: parsed.right, bottom: parsed.bottom };
}

function inBand(top: number, band: TopBand | undefined): boolean {
  if (band === undefined) return true;
  if (band.minTop !== undefined && top < band.minTop) return false;
  if (band.maxTop !== undefined && top >= band.maxTop) return false;
  return true;
}

/**
 * The single node whose exact accessible name is `name` (description first, else text, as nodeName reads it), after the
 * clickable and band filters. Zero or several matches are answers too: the caller must not tap a guess.
 */
export function pickNamedNode(xml: string, name: string, options: PickOptions = {}): NamePick {
  const matches: { node: UiNode; box: Box }[] = [];
  for (const node of parseNodes(xml)) {
    if (nodeName(node) !== name) continue;
    if (options.clickableOnly === true && !node.clickable) continue;
    const box = boxOf(node.bounds);
    if (box === undefined || !inBand(box.top, options.band)) continue;
    matches.push({ node, box });
  }
  if (matches.length === 0) return { kind: "none" };
  if (matches.length > 1) return { kind: "ambiguous", count: matches.length };
  const only = matches[0];
  if (only === undefined) return { kind: "none" };
  return { kind: "one", node: only.node, box: only.box };
}

export type ParentPick =
  | { readonly kind: "one"; readonly text: UiNode; readonly parent: UiNode; readonly box: Box }
  | { readonly kind: "none" }
  | { readonly kind: "ambiguous"; readonly count: number };

function contains(outer: Box, inner: Box): boolean {
  return (
    outer.left <= inner.left && outer.top <= inner.top && outer.right >= inner.right && outer.bottom >= inner.bottom
  );
}

function area(box: Box): number {
  return (box.right - box.left) * (box.bottom - box.top);
}

/**
 * The clickable parent of a text or a content description (lane 3 discovery, P3-AF-PDFACT-001 and P3-AF-LEAK-001). The dialog's
 * "Open" and "Cancel" are TextViews that are not clickable; each sits inside a clickable View whose bounds contain it. The
 * viewer's "More tools" is a View with that content description, not a TextView (its clickable parent has the same bounds).
 * This finds the single node whose exact text (a TextView) or exact content description (any class) is `text`, then the
 * SMALLEST clickable node whose bounds contain it (by area), so a full-screen clickable root does not win. Geometry-free for
 * the caller: it needs only the dump. Ambiguous when the name occurs more than once, or when two containers tie for the
 * smallest area. None when the name is absent or has no clickable container.
 */
export function clickableParentOfText(xml: string, text: string): ParentPick {
  const nodes = parseNodes(xml);
  const matches = nodes.filter((n) => (/TextView$/.test(n.cls) && n.text === text) || n.desc === text);
  if (matches.length === 0) return { kind: "none" };
  if (matches.length > 1) return { kind: "ambiguous", count: matches.length };
  const textNode = matches[0];
  if (textNode === undefined) return { kind: "none" };
  return smallestClickableContaining(nodes, textNode);
}

/**
 * The smallest clickable node among `nodes` whose bounds contain `textNode`, by area (the geometry of clickableParentOfText).
 * For a caller that has already picked the text node by its own rule (a band, a class), so the same containment is reused.
 * Ambiguous when two containers tie for the smallest area; none when no clickable node contains it.
 */
export function smallestClickableContaining(nodes: readonly UiNode[], textNode: UiNode): ParentPick {
  const textBox = boxOf(textNode.bounds);
  if (textBox === undefined) return { kind: "none" };
  const containers: { node: UiNode; box: Box }[] = [];
  for (const node of nodes) {
    if (!node.clickable) continue;
    const box = boxOf(node.bounds);
    if (box !== undefined && contains(box, textBox)) containers.push({ node, box });
  }
  if (containers.length === 0) return { kind: "none" };
  containers.sort((a, b) => area(a.box) - area(b.box));
  const smallest = containers[0];
  if (smallest === undefined) return { kind: "none" };
  const ties = containers.filter((c) => area(c.box) === area(smallest.box));
  if (ties.length > 1) return { kind: "ambiguous", count: ties.length };
  return { kind: "one", text: textNode, parent: smallest.node, box: smallest.box };
}

/** One line for the notes: the clickable parent that was picked, or why none was. */
export function describeParent(pick: ParentPick): string {
  if (pick.kind === "none") return "no clickable parent, not tapped";
  if (pick.kind === "ambiguous") return `${String(pick.count)} candidates, not tapped`;
  return `clickable parent at [${String(pick.box.left)},${String(pick.box.top)}][${String(pick.box.right)},${String(pick.box.bottom)}]`;
}

/** The centre of a box, rounded to whole pixels: where a tap on the node lands. */
export function centreOfBox(box: Box): { x: number; y: number } {
  return { x: Math.round((box.left + box.right) / 2), y: Math.round((box.top + box.bottom) / 2) };
}

/** One line for the notes: what was picked, or why nothing was. */
export function describePick(pick: NamePick): string {
  if (pick.kind === "none") return "no match";
  if (pick.kind === "ambiguous") return `${String(pick.count)} matches, not tapped`;
  return `one match at [${String(pick.box.left)},${String(pick.box.top)}][${String(pick.box.right)},${String(pick.box.bottom)}], clickable ${String(pick.node.clickable)}`;
}
