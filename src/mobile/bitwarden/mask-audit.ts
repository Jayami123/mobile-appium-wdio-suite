/**
 * Accessibility-tree audit of one UiAutomator page source for a known secret (LEAK-001). The page source is what a screen
 * reader or an accessibility service reads, so the audit looks at every node attribute that a reader can announce:
 * text, content-desc and hint. It returns counts only. It never returns a node's text, so the result can be logged.
 *
 * A "length hit" is a node whose text is made only of mask characters and whose length equals the secret's length: that
 * reveals the true length of a masked value. The read-only mask uses a fixed run of characters (source reading:
 * BitwardenPasswordField.kt 165 to 176), so a hit is also reported as a length of the secret, not of the mask.
 */

const MASK_CHARS = /^[•●*∙·]+$/;

export interface MaskAudit {
  /** Nodes read from the source. */
  readonly nodes: number;
  /** Nodes with password="true". */
  readonly passwordNodes: number;
  /** Nodes whose text contains the secret. */
  readonly textHits: number;
  /** Nodes whose content-desc contains the secret. */
  readonly contentDescHits: number;
  /** Nodes whose hint contains the secret. */
  readonly hintHits: number;
  /** Nodes whose text is only mask characters and has the secret's length. */
  readonly lengthHits: number;
}

function unescapeXml(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/** The attributes of each element start tag, in document order. Attribute values are unescaped. */
export function nodeAttributes(xml: string): Array<Record<string, string>> {
  const nodes: Array<Record<string, string>> = [];
  const tag = /<[A-Za-z][^>]*>/g;
  for (const match of xml.matchAll(tag)) {
    const attrs: Record<string, string> = {};
    for (const a of match[0].matchAll(/([A-Za-z][\w:-]*)="([^"]*)"/g)) {
      attrs[a[1] ?? ""] = unescapeXml(a[2] ?? "");
    }
    if (Object.keys(attrs).length > 0) nodes.push(attrs);
  }
  return nodes;
}

/** Counts how the secret shows in the accessibility attributes of one page source. Empty secrets are refused. */
export function auditMask(xml: string, secret: string): MaskAudit {
  if (secret.length === 0) throw new Error("auditMask: the secret is empty");
  const nodes = nodeAttributes(xml);
  let passwordNodes = 0;
  let textHits = 0;
  let contentDescHits = 0;
  let hintHits = 0;
  let lengthHits = 0;
  for (const node of nodes) {
    if (node["password"] === "true") passwordNodes += 1;
    const text = node["text"] ?? "";
    if (text.includes(secret)) textHits += 1;
    if ((node["content-desc"] ?? "").includes(secret)) contentDescHits += 1;
    if ((node["hint"] ?? "").includes(secret)) hintHits += 1;
    if (text.length === secret.length && MASK_CHARS.test(text)) lengthHits += 1;
  }
  return {
    nodes: nodes.length,
    passwordNodes,
    textHits,
    contentDescHits,
    hintHits,
    lengthHits,
  };
}

/** True when no attribute holds the secret and no masked node reveals its length. */
export function maskHolds(audit: MaskAudit): boolean {
  return audit.textHits === 0 && audit.contentDescHits === 0 && audit.hintHits === 0 && audit.lengthHits === 0;
}

/**
 * One line per node for the record: the class, the password flag, the text length and the hits, by label. A hit is the
 * label of the secret and the attribute it appears in (for example "item-pw:text"). No value is returned, so the result
 * can be written to the notes as it is. Several secrets are checked at once (for example the master password and the item
 * password on the same screen).
 */
export interface NodeReport {
  readonly index: number;
  readonly tag: string;
  readonly password: boolean;
  readonly textLength: number;
  readonly maskOnly: boolean;
  readonly hits: readonly string[];
  /**
   * The nearest earlier visible label (a node's own non-empty text or content-desc that is neither a mask nor a secret), so a
   * row can be tied to its control by its label and sibling order. Empty when there is none. Never a secret value.
   */
  readonly label: string;
}

/** The LEAK length rule, stated once: a node exposes a secret's length when its text is only mask characters and that
 * text is exactly as long as the secret. A fixed-length mask (for example eight characters) therefore never matches a
 * longer secret, and a masked field of the secret's own length does. */
export function exposesLength(text: string, secretLength: number): boolean {
  return text.length === secretLength && MASK_CHARS.test(text);
}

export function nodeReports(xml: string, secrets: Readonly<Record<string, string>>): NodeReport[] {
  const out: NodeReport[] = [];
  let index = 0;
  let lastLabel = "";
  const secretValues = Object.values(secrets).filter((v) => v.length > 0);
  const isSecret = (value: string): boolean => secretValues.some((s) => value.includes(s));
  for (const match of xml.matchAll(/<([A-Za-z][\w.]*)([^>]*)>/g)) {
    const tag = match[1] ?? "";
    const attrs: Record<string, string> = {};
    for (const a of (match[2] ?? "").matchAll(/([A-Za-z][\w:-]*)="([^"]*)"/g))
      attrs[a[1] ?? ""] = unescapeXml(a[2] ?? "");
    if (Object.keys(attrs).length === 0) continue;
    index += 1;
    const text = attrs["text"] ?? "";
    const hits: string[] = [];
    for (const [label, secret] of Object.entries(secrets)) {
      if (secret.length === 0) continue;
      if (text.includes(secret)) hits.push(`${label}:text`);
      if ((attrs["content-desc"] ?? "").includes(secret)) hits.push(`${label}:content-desc`);
      if ((attrs["hint"] ?? "").includes(secret)) hits.push(`${label}:hint`);
      if (exposesLength(text, secret.length)) hits.push(`${label}:length`);
    }
    out.push({
      index,
      tag,
      password: attrs["password"] === "true",
      textLength: text.length,
      maskOnly: text.length > 0 && MASK_CHARS.test(text),
      hits,
      label: lastLabel,
    });
    // This node's own visible label becomes the label of the nodes after it (never a mask and never a secret).
    const own = text !== "" ? text : (attrs["content-desc"] ?? "");
    if (own !== "" && !MASK_CHARS.test(own) && !isSecret(own)) lastLabel = own.slice(0, 60);
  }
  return out;
}

/** A copy control, as the page source names it: the label is the node's own content-desc (or text). Never a value. */
export interface CopyControl {
  readonly label: string;
  readonly clickable: boolean;
}

/**
 * The copy controls of one page source, by their own labels. A label is only ever tapped as it appears in the dump of the
 * same step (lane 3 LEAK-002): an unlisted field has no control here and the probe stops with a note for it.
 */
export function copyControls(xml: string): CopyControl[] {
  const seen = new Map<string, boolean>();
  for (const node of nodeAttributes(xml)) {
    const label = (node["content-desc"] ?? "") !== "" ? (node["content-desc"] ?? "") : (node["text"] ?? "");
    if (!/\bcopy\b/i.test(label)) continue;
    const clickable = node["clickable"] === "true";
    seen.set(label, (seen.get(label) ?? false) || clickable);
  }
  return [...seen.entries()].map(([label, clickable]) => ({ label, clickable }));
}
