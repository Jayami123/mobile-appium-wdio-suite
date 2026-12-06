/**
 * Accessibility audit of a page source (it works under FLAG_SECURE, spike G3): every interactive node has a name, and its touch
 * target is at least 48 dp. Interactive = clickable, long-clickable or checkable. A name is the node's own text or content
 * description, or one of a descendant's: Compose puts the label on a child View of the clickable row (dump of run 47612133565,
 * "View id=FloatingOptionsItem" with a child "desc=Lock"). Bounds are pixels; dp = px * 160 / density (`wm density`).
 */
export interface A11yNode {
  readonly id: string;
  readonly className: string;
  readonly name: string;
  readonly widthDp: number;
  readonly heightDp: number;
}

export interface A11yViolation {
  readonly id: string;
  readonly className: string;
  readonly problem: string;
}

export const MIN_TARGET_DP = 48;

interface Raw {
  attrs: Record<string, string>;
  children: Raw[];
}

function parseAttrs(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const m of tag.matchAll(/([A-Za-z0-9_:-]+)="([^"]*)"/g))
    attrs[m[1] ?? ""] = (m[2] ?? "").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  return attrs;
}

/** A small tolerant reader of the UiAutomator2 page source (one element per `<...>`; no external parser). */
function parseTree(xml: string): Raw[] {
  const roots: Raw[] = [];
  const stack: Raw[] = [];
  for (const m of xml.matchAll(/<(\/?)([A-Za-z0-9_.]+)([^>]*?)(\/?)>/g)) {
    const [, closing, tagName, rest, selfClosing] = m;
    if (tagName === "hierarchy" || tagName === undefined) continue;
    if (closing === "/") {
      stack.pop();
      continue;
    }
    const node: Raw = { attrs: { ...parseAttrs(rest ?? ""), "": tagName }, children: [] };
    const parent = stack[stack.length - 1];
    if (parent === undefined) roots.push(node);
    else parent.children.push(node);
    if (selfClosing !== "/") stack.push(node);
  }
  return roots;
}

function bounds(attrs: Record<string, string>): { w: number; h: number } | undefined {
  const m = /^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/.exec(attrs["bounds"] ?? "");
  if (m === null) return undefined;
  return { w: Number(m[3]) - Number(m[1]), h: Number(m[4]) - Number(m[2]) };
}

function nameOf(node: Raw): string {
  const own = (node.attrs["text"] ?? "") || (node.attrs["content-desc"] ?? "");
  if (own !== "") return own;
  for (const child of node.children) {
    const n = nameOf(child);
    if (n !== "") return n;
  }
  return "";
}

export function interactiveNodes(xml: string, density: number): A11yNode[] {
  if (!Number.isFinite(density) || density <= 0) throw new Error("a11y: the density is not a positive number");
  const out: A11yNode[] = [];
  const walk = (node: Raw): void => {
    const a = node.attrs;
    const interactive = a["clickable"] === "true" || a["long-clickable"] === "true" || a["checkable"] === "true";
    const b = bounds(a);
    if (interactive && b !== undefined) {
      out.push({
        id: a["resource-id"] ?? "",
        className: (a["class"] ?? a[""] ?? "").split(".").pop() ?? "",
        name: nameOf(node),
        widthDp: (b.w * 160) / density,
        heightDp: (b.h * 160) / density,
      });
    }
    node.children.forEach(walk);
  };
  parseTree(xml).forEach(walk);
  return out;
}

export function audit(nodes: readonly A11yNode[]): A11yViolation[] {
  const out: A11yViolation[] = [];
  for (const n of nodes) {
    if (n.name.trim() === "")
      out.push({ id: n.id, className: n.className, problem: "no name (text or content description)" });
    if (n.widthDp < MIN_TARGET_DP || n.heightDp < MIN_TARGET_DP) {
      out.push({
        id: n.id,
        className: n.className,
        problem: `touch target ${n.widthDp.toFixed(0)} x ${n.heightDp.toFixed(0)} dp is under ${String(MIN_TARGET_DP)} dp`,
      });
    }
  }
  return out;
}

/** The density from `wm density` ("Physical density: 160", optionally "Override density: 320"); the override wins. */
export function parseDensity(output: string): number {
  const override = /Override density:\s*(\d+)/.exec(output);
  const physical = /Physical density:\s*(\d+)/.exec(output);
  const value = Number((override ?? physical)?.[1]);
  if (!Number.isFinite(value) || value <= 0) throw new Error("a11y: no density in the wm output");
  return value;
}
