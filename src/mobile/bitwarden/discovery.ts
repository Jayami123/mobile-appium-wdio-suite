// TEMPORARY (Phase 2 discovery, D8): removed from the PR once the markers are frozen. It stays in the history.
/**
 * Pure helpers for the Bitwarden discovery walk. The walk reads the page source of each screen and picks the next action
 * from what is on it. The rules use hints from the app source at the pinned tag (test tags and string names); they are
 * only a way to move through the first screens. The selectors that stay in the repo come from the dumps, not from here.
 */

export interface UiNode {
  readonly cls: string;
  readonly resourceId: string;
  readonly text: string;
  readonly contentDesc: string;
  readonly clickable: boolean;
  readonly password: boolean;
  readonly bounds: { readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number } | undefined;
}

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function unescapeXml(value: string): string {
  return value.replace(
    /&(?:#(\d+)|#x([0-9a-f]+)|(amp|lt|gt|quot|apos));/gi,
    (_all, dec?: string, hex?: string, name?: string) => {
      if (dec !== undefined) return String.fromCodePoint(Number(dec));
      if (hex !== undefined) return String.fromCodePoint(parseInt(hex, 16));
      return ENTITIES[(name ?? "").toLowerCase()] ?? "";
    },
  );
}

/** Every element start tag of a UiAutomator2 page source, as a node. */
export function parseNodes(xml: string): UiNode[] {
  const nodes: UiNode[] = [];
  for (const tag of xml.matchAll(/<([\w.$]+)\s([^>]*?)\/?>/g)) {
    const attrs = new Map<string, string>();
    for (const attr of (tag[2] ?? "").matchAll(/([\w:-]+)="([^"]*)"/g))
      attrs.set(attr[1] ?? "", unescapeXml(attr[2] ?? ""));
    const box = /^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/.exec(attrs.get("bounds") ?? "");
    nodes.push({
      cls: attrs.get("class") ?? tag[1] ?? "",
      resourceId: attrs.get("resource-id") ?? "",
      text: attrs.get("text") ?? "",
      contentDesc: attrs.get("content-desc") ?? "",
      clickable: attrs.get("clickable") === "true",
      password: attrs.get("password") === "true",
      bounds: box ? { x1: Number(box[1]), y1: Number(box[2]), x2: Number(box[3]), y2: Number(box[4]) } : undefined,
    });
  }
  return nodes;
}

export function centre(node: UiNode): { x: number; y: number } | undefined {
  const b = node.bounds;
  return b === undefined ? undefined : { x: Math.round((b.x1 + b.x2) / 2), y: Math.round((b.y1 + b.y2) / 2) };
}

const isEditable = (n: UiNode): boolean => /EditText/.test(n.cls);

/** A node with the id fragment, else (preferring a clickable one) a node whose text or description matches. */
function find(nodes: readonly UiNode[], idPart: string | undefined, label: RegExp | undefined): UiNode | undefined {
  if (idPart !== undefined) {
    const byId = nodes.find((n) => n.resourceId.includes(idPart) && centre(n) !== undefined);
    if (byId !== undefined) return byId;
  }
  if (label === undefined) return undefined;
  const labelled = nodes.filter((n) => (label.test(n.text) || label.test(n.contentDesc)) && centre(n) !== undefined);
  return labelled.find((n) => n.clickable) ?? labelled[0];
}

export interface WalkState {
  welcomeTapped: boolean;
  regionOpened: boolean;
  selfHosted: boolean;
  serverTyped: boolean;
  serverSaved: boolean;
  emailTyped: boolean;
  passwordTyped: boolean;
  loginTapped: boolean;
  waits: number;
}

export const NEW_WALK: WalkState = {
  welcomeTapped: false,
  regionOpened: false,
  selfHosted: false,
  serverTyped: false,
  serverSaved: false,
  emailTyped: false,
  passwordTyped: false,
  loginTapped: false,
  waits: 0,
};

export type Action =
  | { readonly kind: "tap"; readonly node: UiNode; readonly why: string }
  | { readonly kind: "type"; readonly node: UiNode; readonly field: "server" | "email" | "password" }
  | { readonly kind: "stop"; readonly reason: string }
  | { readonly kind: "wait" };

export const MAX_WAITS = 20;
/** Looks (about 3 s each) allowed for the log-in to finish before an unchanged unknown screen ends the walk. */
export const POST_LOGIN_WAITS = 15;

/** What the walk types, to tell from the dump whether a field already holds it. Values only go to the comparison. */
export interface Expect {
  readonly server: string;
  readonly email: string;
}

/** The "Self-hosted" row of the region dialog, from the dialog's own dump: the clickable row around the name, else the name. */
function selfHostedRow(nodes: readonly UiNode[]): UiNode | undefined {
  const name = nodes.find(
    (n) => n.resourceId.includes("AlertRadioButtonOptionName") && /^self-hosted$/i.test(n.text.trim()),
  );
  const at = name === undefined ? undefined : centre(name);
  if (name === undefined || at === undefined) return undefined;
  const row = nodes.find((n) => {
    const b = n.bounds;
    return (
      n.clickable &&
      n.resourceId.includes("AlertRadioButtonOption") &&
      !n.resourceId.includes("Name") &&
      b !== undefined &&
      b.x1 <= at.x &&
      at.x <= b.x2 &&
      b.y1 <= at.y &&
      at.y <= b.y2
    );
  });
  return row ?? name;
}

/**
 * The next action for the screen in `nodes`, decided from what the current dump shows. `state` only holds what a dump
 * cannot show (a tap that was made); a field that already holds the expected text counts as typed.
 * `state` is updated by the caller after the action has been performed.
 */
export function nextAction(nodes: readonly UiNode[], state: WalkState, expect?: Expect): Action {
  // After the log-in tap nothing is tapped any more: the vault list ends the walk; anything else is frozen and the walk stops.
  if (state.loginTapped) {
    const vault = nodes.some(
      (n) => n.resourceId.includes("AddItemButton") || /^(add item|search vault)$/i.test(n.contentDesc),
    );
    if (vault && !nodes.some(isEditable)) {
      return { kind: "stop", reason: "vault-like screen (add item or search vault control, no input field)" };
    }
    return state.waits >= POST_LOGIN_WAITS
      ? { kind: "stop", reason: "a screen that is not the vault list followed the log-in tap; frozen, no tap guessed" }
      : { kind: "wait" };
  }

  const deny = nodes.find((n) => /:id\/permission_deny(_and_dont_ask_again)?_button$/.test(n.resourceId));
  if (deny !== undefined) return { kind: "tap", node: deny, why: "permission-deny" };

  const row = selfHostedRow(nodes);
  if (row !== undefined) return { kind: "tap", node: row, why: "region-self-hosted" };

  const dismiss = nodes.find(
    (n) =>
      n.clickable && /^(not now|no thanks|skip|later|maybe later|dismiss|got it|ok)$/i.test(n.text.trim()) && centre(n),
  );
  if (dismiss !== undefined)
    return { kind: "tap", node: dismiss, why: `overlay-${dismiss.text.trim().toLowerCase().replace(/\s+/g, "-")}` };

  const password = nodes.find((n) => isEditable(n) && n.resourceId.includes("MasterPasswordEntry"));
  if (password !== undefined) {
    if (!state.passwordTyped) return { kind: "type", node: password, field: "password" };
    const login = find(nodes, "LogInWithMasterPasswordButton", /^log in with master password$/i);
    if (login !== undefined) return { kind: "tap", node: login, why: "log-in-with-master-password" };
    return waitOrStop(state);
  }

  const server = nodes.find((n) => isEditable(n) && n.resourceId.includes("ServerUrlEntry"));
  if (server !== undefined) {
    const host = expect === undefined ? undefined : new URL(expect.server).host;
    const typed = state.serverTyped || (host !== undefined && server.text.includes(host));
    if (!typed) return { kind: "type", node: server, field: "server" };
    const save = find(nodes, "SaveButton", /^save$/i);
    if (!state.serverSaved && save !== undefined) return { kind: "tap", node: save, why: "server-save" };
    return waitOrStop(state);
  }

  const email = nodes.find((n) => isEditable(n) && n.resourceId.includes("EmailAddressEntry"));
  if (email !== undefined) {
    if (!state.selfHosted && !state.regionOpened) {
      const region = find(nodes, "RegionSelectorDropdown", /logging in on/i);
      if (region !== undefined) return { kind: "tap", node: region, why: "region-selector" };
    }
    if (state.serverSaved) {
      const typed = state.emailTyped || (expect !== undefined && email.text === expect.email);
      if (!typed) return { kind: "type", node: email, field: "email" };
      const next = find(nodes, "ContinueButton", /^continue$/i);
      if (next !== undefined) return { kind: "tap", node: next, why: "email-continue" };
    }
    return waitOrStop(state);
  }

  const vaultLike = nodes.some(
    (n) => n.resourceId.includes("AddItemButton") || /^(add item|search vault)$/i.test(n.contentDesc),
  );
  if (vaultLike && !nodes.some(isEditable))
    return { kind: "stop", reason: "vault-like screen (add item or search vault control, no input field)" };

  const welcome = find(nodes, "ChooseLoginButton", /^log in$/i);
  if (!state.welcomeTapped && welcome !== undefined) return { kind: "tap", node: welcome, why: "welcome-log-in" };

  return waitOrStop(state);
}

function waitOrStop(state: WalkState): Action {
  return state.waits >= MAX_WAITS
    ? { kind: "stop", reason: `no rule matched for ${String(MAX_WAITS)} looks in a row` }
    : { kind: "wait" };
}

/** Applies what a performed action means to the walk state. */
export function afterAction(state: WalkState, action: Action): WalkState {
  if (action.kind === "wait") return { ...state, waits: state.waits + 1 };
  const next: WalkState = { ...state, waits: 0 };
  if (action.kind === "type") {
    if (action.field === "server") next.serverTyped = true;
    if (action.field === "email") next.emailTyped = true;
    if (action.field === "password") next.passwordTyped = true;
  } else if (action.kind === "tap") {
    if (action.why === "welcome-log-in") next.welcomeTapped = true;
    if (action.why === "region-selector") next.regionOpened = true;
    if (action.why === "region-self-hosted") next.selfHosted = true;
    if (action.why === "server-save") next.serverSaved = true;
    if (action.why === "log-in-with-master-password") next.loginTapped = true;
  }
  return next;
}

/** A short signature of a screen (ids, texts, descriptions), to tell whether two looks are the same screen. */
export function screenSignature(nodes: readonly UiNode[]): string {
  return nodes
    .map((n) => `${n.resourceId}|${n.password ? "" : n.text}|${n.contentDesc}`)
    .filter((s) => s !== "||")
    .join("\n");
}
