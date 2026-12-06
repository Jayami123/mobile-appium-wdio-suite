/**
 * Page-source audit for the A11Y cases (P3-OT-A11Y-001 and -002). It reads the UiAutomator2 hierarchy as text: no XML
 * dependency, one `<tag attr="value" ...>` at a time. Names come from `text` (the WebView puts the accessible name there)
 * and `content-desc`; nothing is guessed about nodes that carry neither.
 */
export interface Bounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface A11yNode {
  readonly cls: string;
  readonly text: string;
  readonly desc: string;
  readonly hint: string;
  readonly clickable: boolean;
  readonly checkable: boolean;
  readonly enabled: boolean;
  readonly bounds: Bounds | undefined;
  readonly pkg: string;
}

const ATTR = /([A-Za-z-]+)="([^"]*)"/g;
const BOUNDS = /^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/;
const unescape = (s: string): string =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

export function parseBounds(text: string): Bounds | undefined {
  const m = BOUNDS.exec(text);
  if (m === null) return undefined;
  return { left: Number(m[1]), top: Number(m[2]), right: Number(m[3]), bottom: Number(m[4]) };
}

/** Every element of the hierarchy that has a class attribute, in document order. */
export function parseNodes(source: string): A11yNode[] {
  const nodes: A11yNode[] = [];
  for (const tag of source.match(/<[A-Za-z][^<>]*?>/g) ?? []) {
    const attrs = new Map<string, string>();
    for (const m of tag.matchAll(ATTR)) attrs.set(m[1] ?? "", unescape(m[2] ?? ""));
    const cls = attrs.get("class");
    if (cls === undefined || cls === "hierarchy") continue;
    nodes.push({
      cls,
      text: attrs.get("text") ?? "",
      desc: attrs.get("content-desc") ?? "",
      hint: attrs.get("hint") ?? "",
      clickable: attrs.get("clickable") === "true",
      checkable: attrs.get("checkable") === "true",
      enabled: attrs.get("enabled") !== "false",
      bounds: parseBounds(attrs.get("bounds") ?? ""),
      pkg: attrs.get("package") ?? "",
    });
  }
  return nodes;
}

/** Display size from the hierarchy's root element (pixels), when present. */
export function displaySize(source: string): { width: number; height: number } | undefined {
  const m = /<hierarchy[^>]*\bwidth="(\d+)"[^>]*\bheight="(\d+)"/.exec(source);
  if (m !== null) return { width: Number(m[1]), height: Number(m[2]) };
  const r = /<hierarchy[^>]*\bheight="(\d+)"[^>]*\bwidth="(\d+)"/.exec(source);
  return r === null ? undefined : { width: Number(r[2]), height: Number(r[1]) };
}

/** Interactive: the app's own nodes that can be clicked or toggled and are enabled. */
export function interactive(nodes: readonly A11yNode[], pkg: string): A11yNode[] {
  return nodes.filter((n) => n.pkg === pkg && n.enabled && (n.clickable || n.checkable) && n.bounds !== undefined);
}

/** The accessible name of a node: its text, else its content description, else its hint. Empty when it has none. */
export function nameOf(node: A11yNode): string {
  return (node.text || node.desc || node.hint).trim();
}

export function unnamed(nodes: readonly A11yNode[]): A11yNode[] {
  return nodes.filter((n) => nameOf(n) === "");
}

export interface TargetFinding {
  readonly name: string;
  readonly cls: string;
  readonly widthDp: number;
  readonly heightDp: number;
}

/** Targets smaller than `minDp` in either direction. `density` is dpi: 160 dpi means one pixel per dp. */
export function smallTargets(nodes: readonly A11yNode[], density: number, minDp = 48): TargetFinding[] {
  const out: TargetFinding[] = [];
  for (const n of nodes) {
    if (n.bounds === undefined) continue;
    const widthDp = ((n.bounds.right - n.bounds.left) * 160) / density;
    const heightDp = ((n.bounds.bottom - n.bounds.top) * 160) / density;
    if (widthDp < minDp || heightDp < minDp) {
      out.push({
        name: nameOf(n),
        cls: n.cls.split(".").pop() ?? n.cls,
        widthDp: Math.round(widthDp),
        heightDp: Math.round(heightDp),
      });
    }
  }
  return out;
}

/** Nodes whose bounds are not inside the display. */
export function outsideDisplay(nodes: readonly A11yNode[], size: { width: number; height: number }): A11yNode[] {
  return nodes.filter(
    (n) =>
      n.bounds !== undefined &&
      (n.bounds.left < 0 || n.bounds.top < 0 || n.bounds.right > size.width || n.bounds.bottom > size.height),
  );
}

/**
 * WCAG 2.2 SC 2.5.8 "Spacing" exception: an undersized target (under 24 dp) passes when a 24 dp circle centred on its box
 * touches no other target and no circle of another undersized target. Reported next to the strict result, never instead of it.
 */
export function spacingExceptionApplies(target: A11yNode, others: readonly A11yNode[], density: number): boolean {
  const b = target.bounds;
  if (b === undefined) return false;
  const px = (dp: number): number => (dp * density) / 160;
  const r = px(12);
  const cx = (b.left + b.right) / 2;
  const cy = (b.top + b.bottom) / 2;
  const undersized = (n: A11yNode): boolean =>
    n.bounds !== undefined && (n.bounds.right - n.bounds.left < px(24) || n.bounds.bottom - n.bounds.top < px(24));
  for (const o of others) {
    const ob = o.bounds;
    if (o === target || ob === undefined) continue;
    if (undersized(o)) {
      const ox = (ob.left + ob.right) / 2;
      const oy = (ob.top + ob.bottom) / 2;
      if (Math.hypot(cx - ox, cy - oy) < 2 * r) return false;
    } else {
      const nx = Math.max(ob.left, Math.min(cx, ob.right));
      const ny = Math.max(ob.top, Math.min(cy, ob.bottom));
      if (Math.hypot(cx - nx, cy - ny) < r) return false;
    }
  }
  return true;
}
