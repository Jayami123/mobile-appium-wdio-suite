import { nodeName, parseNodes, type UiNode } from "./nodes.js";

/** Pure helpers over a page source, used by the discovery specs and kept for the case specs that need the same reads. */

/** Names of clickable nodes, and of the labelled descendants that sit inside a clickable parent (the merged rule, D16). */
export function clickableNames(xml: string): string[] {
  const seen = new Set<string>();
  for (const node of parseNodes(xml)) if (node.clickable && nodeName(node) !== "") seen.add(nodeName(node));
  return [...seen];
}

/** Nodes whose class is an editable text field. */
export function editFields(xml: string): UiNode[] {
  return parseNodes(xml).filter((n) => /EditText|TextField/.test(n.cls));
}

/** "[l,t][r,b]" to numbers, or undefined. */
export function parseBounds(bounds: string): { left: number; top: number; right: number; bottom: number } | undefined {
  const m = /^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/.exec(bounds);
  return m === null ? undefined : { left: Number(m[1]), top: Number(m[2]), right: Number(m[3]), bottom: Number(m[4]) };
}

/** The node with the largest area that is still smaller than `maxFraction` of the screen: the page canvas, usually. */
export function largestInnerNode(xml: string, screenArea: number, maxFraction = 0.95): UiNode | undefined {
  let best: UiNode | undefined;
  let bestArea = 0;
  for (const node of parseNodes(xml)) {
    const b = parseBounds(node.bounds);
    if (b === undefined) continue;
    const area = (b.right - b.left) * (b.bottom - b.top);
    if (area < screenArea * maxFraction && area > bestArea) {
      best = node;
      bestArea = area;
    }
  }
  return best;
}

/** First name that matches the pattern, in document order. */
export function firstNameMatching(names: readonly string[], pattern: RegExp): string | undefined {
  return names.find((n) => pattern.test(n));
}
