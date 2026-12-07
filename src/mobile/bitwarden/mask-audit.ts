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
