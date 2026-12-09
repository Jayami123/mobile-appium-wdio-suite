/**
 * Reads an Appium UiAutomator2 page source into plain nodes. The Artefact app is Compose with no resource ids or test
 * tags, so screens are told apart by exact text or accessible name (docs/plans/2026-12-06-p3-artefact-smoke.md).
 */
export interface UiNode {
  readonly cls: string;
  readonly text: string;
  readonly desc: string;
  readonly id: string;
  readonly pkg: string;
  readonly clickable: boolean;
  readonly bounds: string;
}

const ENTITIES: Readonly<Record<string, string>> = {
  "&quot;": '"',
  "&apos;": "'",
  "&lt;": "<",
  "&gt;": ">",
  "&amp;": "&",
};
export const decode = (value: string): string =>
  value
    .replace(/&#(\d+);/g, (_m, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&(quot|apos|lt|gt|amp);/g, (entity) => ENTITIES[entity] ?? entity);

export function parseNodes(xml: string): UiNode[] {
  const nodes: UiNode[] = [];
  for (const match of xml.matchAll(/<([A-Za-z_][\w.$]*)\s([^>]*?)\/?>/g)) {
    const attrs: Record<string, string> = {};
    for (const attr of (match[2] ?? "").matchAll(/([\w-]+)="([^"]*)"/g)) attrs[attr[1] ?? ""] = decode(attr[2] ?? "");
    if (attrs["bounds"] === undefined) continue;
    nodes.push({
      cls: match[1] ?? "",
      text: attrs["text"] ?? "",
      desc: attrs["content-desc"] ?? "",
      id: attrs["resource-id"] ?? "",
      pkg: attrs["package"] ?? "",
      clickable: attrs["clickable"] === "true",
      bounds: attrs["bounds"],
    });
  }
  return nodes;
}

/** The accessible name: the description when there is one, else the text. Whitespace-only counts as none. */
export function nodeName(node: UiNode): string {
  return (node.desc.trim() !== "" ? node.desc : node.text).trim();
}

/** Every distinct accessible name on the screen, in document order. */
export function visibleNames(xml: string): string[] {
  const seen = new Set<string>();
  for (const node of parseNodes(xml)) {
    const name = nodeName(node);
    if (name !== "") seen.add(name);
  }
  return [...seen];
}

const quote = (value: string): string => `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** UiSelector for a node by its exact text, else its exact description. Undefined for a node with neither. */
export function selectorFor(node: UiNode): string | undefined {
  if (node.text.trim() !== "") return `android=new UiSelector().text(${quote(node.text)})`;
  if (node.desc.trim() !== "") return `android=new UiSelector().description(${quote(node.desc)})`;
  return undefined;
}

export const byText = (text: string): string => `android=new UiSelector().text(${quote(text)})`;
export const byDescription = (desc: string): string => `android=new UiSelector().description(${quote(desc)})`;
