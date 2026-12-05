import { parseNodes, type UiNode } from "./nodes.js";

/** "[l,t][r,b]" to numbers. Undefined for anything else. */
function box(bounds: string): { left: number; top: number; bottom: number } | undefined {
  const m = /^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/.exec(bounds);
  return m === null ? undefined : { left: Number(m[1]), top: Number(m[2]), bottom: Number(m[4]) };
}

/**
 * True when the viewer header is on screen: a `title` text sitting directly above the `pageCount` text, with the same
 * left edge. Home nodes stay in the accessibility tree under the viewer and the app lists the opened file in its Recent
 * area, so the title text alone can match twice (run 47563998999, page-source.xml: the header at [76,16][152,35] and a
 * home entry at [81,79][215,101]). No resource id or container exists to scope it (Compose, no test tags), so the
 * scope is this geometry, taken from run 47561628026 `run/003-viewer.xml` and run 47563998999 `page-source.xml`.
 */
export function viewerMarkerShown(xml: string, title: string, pageCount: string): boolean {
  const nodes: UiNode[] = parseNodes(xml);
  const pages = nodes.filter((n) => n.text === pageCount);
  return nodes
    .filter((n) => n.text === title)
    .some((t) => {
      const above = box(t.bounds);
      return (
        above !== undefined &&
        pages.some((p) => {
          const below = box(p.bounds);
          return (
            below !== undefined &&
            Math.abs(above.left - below.left) <= 4 &&
            below.top - above.bottom >= -2 &&
            below.top - above.bottom <= 10
          );
        })
      );
    });
}
