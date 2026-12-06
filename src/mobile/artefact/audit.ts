import { parseBounds } from "./probe-nodes.js";

/**
 * The accessibility audit of P3-AF-A11Y-001 and A11Y-002 (docs/plans/2026-12-06-p3-af-lane2.md, D16): from a page source, every interactive
 * node of the app, whether it is NAMED (strictly: its own text or description; merged: it or any descendant has one, the way Compose merges a
 * clickable parent with its labelled child), how big its touch target is in dp, and whether it lies inside the display. Pure; the screens
 * and the frozen lists come from discovery dumps.
 */
export interface TreeNode {
  readonly cls: string;
  readonly pkg: string;
  readonly text: string;
  readonly desc: string;
  readonly clickable: boolean;
  readonly enabled: boolean;
  readonly bounds: string;
  readonly children: TreeNode[];
}

const ENTITIES: Readonly<Record<string, string>> = {
  "&quot;": '"',
  "&apos;": "'",
  "&lt;": "<",
  "&gt;": ">",
  "&amp;": "&",
};
const decode = (v: string): string =>
  v
    .replace(/&#(\d+);/g, (_m, c: string) => String.fromCodePoint(Number(c)))
    .replace(/&(quot|apos|lt|gt|amp);/g, (e) => ENTITIES[e] ?? e);

/** The page source as a forest. Tags that are not elements (the XML declaration) are skipped. */
export function parseTree(xml: string): TreeNode[] {
  const roots: TreeNode[] = [];
  const stack: TreeNode[] = [];
  for (const m of xml.matchAll(/<(\/?)([A-Za-z_][\w.$-]*)((?:\s[^>]*?)?)(\/?)>/g)) {
    const [, closing, cls = "", attrText = "", selfClose] = m;
    if (closing === "/") {
      stack.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of attrText.matchAll(/([\w-]+)="([^"]*)"/g)) attrs[a[1] ?? ""] = decode(a[2] ?? "");
    const node: TreeNode = {
      cls,
      pkg: attrs["package"] ?? "",
      text: attrs["text"] ?? "",
      desc: attrs["content-desc"] ?? "",
      clickable: attrs["clickable"] === "true",
      enabled: attrs["enabled"] !== "false",
      bounds: attrs["bounds"] ?? "",
      children: [],
    };
    const parent = stack.at(-1);
    if (parent === undefined) roots.push(node);
    else parent.children.push(node);
    if (selfClose !== "/") stack.push(node);
  }
  return roots;
}

export function* walk(nodes: readonly TreeNode[]): Generator<TreeNode> {
  for (const n of nodes) {
    yield n;
    yield* walk(n.children);
  }
}

export const ownName = (n: TreeNode): string => (n.desc.trim() !== "" ? n.desc : n.text).trim();

/** The node's own name, else the first name among its descendants (depth first). */
export function mergedName(n: TreeNode): string {
  const own = ownName(n);
  if (own !== "") return own;
  for (const c of n.children) {
    const found = mergedName(c);
    if (found !== "") return found;
  }
  return "";
}

export interface AuditItem {
  readonly cls: string;
  readonly bounds: string;
  /** The merged name ("" when none). */
  readonly name: string;
  readonly strictNamed: boolean;
  readonly mergedNamed: boolean;
  readonly widthDp: number;
  readonly heightDp: number;
  readonly insideDisplay: boolean;
}

export interface AuditResult {
  readonly interactive: number;
  readonly items: readonly AuditItem[];
  /** Interactive nodes with no merged name: the gate of A11Y-001. */
  readonly unnamedMerged: readonly AuditItem[];
  /** Interactive nodes with no strict name: observations only. */
  readonly unnamedStrict: readonly AuditItem[];
  /** Named interactive nodes below 48 dp on either axis: the gate of A11Y-002. */
  readonly small: readonly AuditItem[];
  /** Named interactive nodes not fully inside the display: the font-scale clause. */
  readonly outside: readonly AuditItem[];
}

export const MIN_TARGET_DP = 48;

export interface AuditOptions {
  /**
   * Audit only the screen on top that holds this named node: home nodes stay in the tree under a viewer (run 47563998999), so the viewer is the
   * LAST of two or more sibling subtrees at the first level where the anchor sits in the last one. Without an anchor the whole tree is audited.
   */
  readonly scopeAnchor?: string;
  readonly appPackage: string;
  readonly densityDpi: number;
  readonly width: number;
  readonly height: number;
}

function pathTo(nodes: readonly TreeNode[], name: string): TreeNode[] | undefined {
  for (const n of nodes) {
    if (ownName(n) === name) return [n];
    const below = pathTo(n.children, name);
    if (below !== undefined) return [n, ...below];
  }
  return undefined;
}

/** The subtree of the top screen holding the anchor (see `AuditOptions.scopeAnchor`); the whole forest when it cannot be told. */
export function scopeOf(roots: readonly TreeNode[], anchor: string): readonly TreeNode[] {
  const path = pathTo(roots, anchor);
  if (path === undefined) return roots;
  for (let i = 0; i + 1 < path.length; i++) {
    const node = path[i];
    const next = path[i + 1];
    if (node !== undefined && next !== undefined && node.children.length > 1 && node.children.at(-1) === next)
      return [next];
  }
  return roots;
}

export function auditScreen(xml: string, options: AuditOptions): AuditResult {
  if (!(options.densityDpi > 0)) throw new Error("audit: the density must be positive");
  const dp = (px: number): number => (px * 160) / options.densityDpi;
  const items: AuditItem[] = [];
  const forest = parseTree(xml);
  const scoped = options.scopeAnchor === undefined ? forest : scopeOf(forest, options.scopeAnchor);
  for (const n of walk(scoped)) {
    if (!n.clickable || !n.enabled || n.pkg !== options.appPackage) continue;
    const b = parseBounds(n.bounds);
    if (b === undefined) continue;
    const name = mergedName(n);
    items.push({
      cls: n.cls,
      bounds: n.bounds,
      name,
      strictNamed: ownName(n) !== "",
      mergedNamed: name !== "",
      widthDp: Math.round(dp(b.right - b.left) * 10) / 10,
      heightDp: Math.round(dp(b.bottom - b.top) * 10) / 10,
      insideDisplay: b.left >= 0 && b.top >= 0 && b.right <= options.width && b.bottom <= options.height,
    });
  }
  const named = items.filter((i) => i.mergedNamed);
  return {
    interactive: items.length,
    items,
    unnamedMerged: items.filter((i) => !i.mergedNamed),
    unnamedStrict: items.filter((i) => !i.strictNamed),
    small: named.filter((i) => i.widthDp < MIN_TARGET_DP || i.heightDp < MIN_TARGET_DP),
    outside: named.filter((i) => !i.insideDisplay),
  };
}
