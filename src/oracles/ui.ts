/**
 * Pure helpers for the UiAutomator2 page source and for `dumpsys` output. No device access here, so every function is
 * unit-tested. Shapes were read from the dumps of probe runs 47188211827, 47191427051 and 47400560542.
 */

export type Bounds = readonly [number, number, number, number];

export interface UiNode {
  readonly cls: string;
  readonly pkg: string;
  readonly id: string;
  readonly text: string;
  readonly desc: string;
  readonly clickable: boolean;
  readonly password: boolean;
  readonly bounds: Bounds | undefined;
}

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
  "&#10;": "\n",
  "&#13;": "\r",
};

function decode(value: string): string {
  return value.replace(/&(amp|lt|gt|quot|apos|#10|#13);/g, (m) => ENTITIES[m] ?? m);
}

/** Parses a page source into nodes. No XML library: the attribute grammar of UiAutomator2 is regular. */
export function parseNodes(xml: string): UiNode[] {
  const nodes: UiNode[] = [];
  for (const match of xml.matchAll(/<(?!\/|\?|hierarchy)([A-Za-z0-9_.$]+)\b([^>]*?)\/?>/g)) {
    const attrs: Record<string, string> = {};
    for (const a of (match[2] ?? "").matchAll(/([A-Za-z][A-Za-z0-9_-]*)="([^"]*)"/g)) {
      attrs[a[1] ?? ""] = decode(a[2] ?? "");
    }
    const b = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(attrs["bounds"] ?? "");
    nodes.push({
      cls: attrs["class"] ?? match[1] ?? "",
      pkg: attrs["package"] ?? "",
      id: attrs["resource-id"] ?? "",
      text: attrs["text"] ?? "",
      desc: attrs["content-desc"] ?? "",
      clickable: attrs["clickable"] === "true",
      password: attrs["password"] === "true",
      bounds: b ? [Number(b[1]), Number(b[2]), Number(b[3]), Number(b[4])] : undefined,
    });
  }
  return nodes;
}

/** Exact matchers only. There is no substring or regular-expression matcher here on purpose. */
export const byId =
  (id: string) =>
  (n: UiNode): boolean =>
    n.id === id;
export const byText =
  (text: string) =>
  (n: UiNode): boolean =>
    n.text === text;
export const byDesc =
  (desc: string) =>
  (n: UiNode): boolean =>
    n.desc === desc;

export function contains(outer: Bounds, inner: Bounds): boolean {
  return outer[0] <= inner[0] && outer[1] <= inner[1] && outer[2] >= inner[2] && outer[3] >= inner[3];
}

const areaOf = (b: Bounds): number => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);

/**
 * The smallest clickable node whose bounds contain the target's bounds. Element X draws "Sign in manually" and
 * "Not now" as non-clickable text inside a clickable View, so the tap goes to that View.
 */
export function clickableAncestor(nodes: readonly UiNode[], target: UiNode): UiNode | undefined {
  const tb = target.bounds;
  if (tb === undefined) return undefined;
  let best: UiNode | undefined;
  for (const n of nodes) {
    if (!n.clickable || n.bounds === undefined || n.pkg !== target.pkg || !contains(n.bounds, tb)) continue;
    if (best?.bounds === undefined || areaOf(n.bounds) < areaOf(best.bounds)) best = n;
  }
  return best;
}

export function centre(n: UiNode): { x: number; y: number } {
  if (n.bounds === undefined) throw new Error("centre: node has no bounds");
  return { x: Math.round((n.bounds[0] + n.bounds[2]) / 2), y: Math.round((n.bounds[1] + n.bounds[3]) / 2) };
}

export interface DialogDeny {
  readonly deny: UiNode;
  readonly pkg: string;
  readonly message: string;
}

const SYSTEM_PKG = /permissioncontroller|inputmethod|keyboard/i;
const DENY_TEXT = /^(deny|don.?t allow|not now)$/i;
const ALLOW_TEXT = /^(allow|while using the app)$/i;

/**
 * Finds a system or keyboard permission dialog that is not the app's own, and its deny button. The guard only ever
 * denies. A dialog with an allow button and no deny button is reported with `allowOnly` and left alone.
 */
export function findPermissionDialog(
  nodes: readonly UiNode[],
  appPkg: string,
): { deny?: DialogDeny; allowOnly: boolean } | undefined {
  const foreign = nodes.filter((n) => n.pkg !== "" && (n.pkg !== appPkg || SYSTEM_PKG.test(n.pkg)));
  const deny = foreign.find(
    (n) =>
      n.id.endsWith("permission_deny_button") ||
      n.id.endsWith("permission_deny_and_dont_ask_again_button") ||
      DENY_TEXT.test(n.text),
  );
  const allow = foreign.some((n) => n.id.endsWith("permission_allow_button") || ALLOW_TEXT.test(n.text));
  if (deny === undefined) return allow ? { allowOnly: true } : undefined;
  const message = foreign.find((n) => n.id.endsWith("permission_message"));
  return { deny: { deny, pkg: deny.pkg, message: message?.text ?? "" }, allowOnly: false };
}

export interface Focus {
  readonly pkg: string;
  readonly activity: string;
}

const COMPONENT = /([A-Za-z][A-Za-z0-9_.]*)\/([A-Za-z0-9_.$]+)/;

function componentOf(line: string | undefined): Focus | undefined {
  const m = COMPONENT.exec(line ?? "");
  return m ? { pkg: m[1] ?? "", activity: m[2] ?? "" } : undefined;
}

/** Reads the focused package and activity from `dumpsys window windows` and `dumpsys activity activities`. */
export function parseFocus(windowDump: string, activityDump: string): Focus | undefined {
  const find = (text: string, re: RegExp): string | undefined => text.split("\n").find((l) => re.test(l));
  return (
    componentOf(find(windowDump, /mCurrentFocus=/)) ??
    componentOf(find(activityDump, /topResumedActivity=|mResumedActivity/)) ??
    componentOf(find(windowDump, /mFocusedApp=/))
  );
}

/**
 * True when `ls -laZ <dir>/<hash>.0` shows the user CA written with owner system and mode 644. This is the SP-15 rule.
 * Whether the app trusts it shows only in the app's behaviour.
 */
export function caListingOk(listing: string, hash: string): boolean {
  return new RegExp(`^-rw-r--r--\\s+\\d+\\s+system\\s+system\\s+\\S+\\s+.*${hash}\\.0\\s*$`, "m").test(listing.trim());
}

/** Resource ids and visible names on a screen, for the discovery evidence file. Names only; no text longer than 80. */
export function describeScreen(nodes: readonly UiNode[]): { ids: string[]; names: string[] } {
  const ids = [...new Set(nodes.filter((n) => n.id !== "").map((n) => n.id))];
  const names = [
    ...new Set(nodes.map((n) => (n.text !== "" ? n.text : n.desc)).filter((s) => s !== "" && s.length <= 80)),
  ];
  return { ids, names };
}
