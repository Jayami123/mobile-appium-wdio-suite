import { nodeAttributes } from "./mask-audit.js";

/**
 * The accept button of the error alert in one page source. The button is the clickable node with resource-id AcceptAlertButton
 * (screens.ts BW.alertOkay). In the recorded dump (CI run 47756715038, sync-002 a-save-alert.xml) that node has NO text and NO
 * content-desc: its label "Okay" is a separate, non-clickable View with the SAME bounds. So the label is read from the button's
 * own text or content-desc first, and otherwise from the node that shares its bounds. The label comes from the same dump the tap
 * is made from; nothing is guessed. Returns undefined when the page has no accept button.
 */
export interface AlertAccept {
  /** The label to tap by (content-desc or text), or undefined when neither the button nor a node at its bounds carries one. */
  readonly label: string | undefined;
  /** The button's bounds as the dump prints them, for the record. */
  readonly bounds: string;
}

export function alertAccept(xml: string): AlertAccept | undefined {
  const nodes = nodeAttributes(xml);
  const button = nodes.find((n) => n["resource-id"] === "AcceptAlertButton");
  if (button === undefined) return undefined;
  const bounds = button["bounds"] ?? "";
  const own = button["content-desc"] ?? "";
  if (own !== "") return { label: own, bounds };
  const ownText = button["text"] ?? "";
  if (ownText !== "") return { label: ownText, bounds };
  const labelled = nodes.find(
    (n) => n !== button && n["bounds"] === bounds && ((n["content-desc"] ?? "") !== "" || (n["text"] ?? "") !== ""),
  );
  const label =
    labelled === undefined
      ? undefined
      : (labelled["content-desc"] ?? "") !== ""
        ? labelled["content-desc"]
        : labelled["text"];
  return { label, bounds };
}

/** The accept button's label alone (undefined when there is no button or no label). */
export function alertButtonLabel(xml: string): string | undefined {
  return alertAccept(xml)?.label;
}

/**
 * The refusal text of an alert, with typographic apostrophes folded to the ASCII one, so that "Cipher doesn't exist" matches
 * the same words written either way (the server's text is the reference; this only normalises the quote mark).
 */
export function normaliseQuotes(text: string): string {
  return text.replace(/[‘’ʼ]/g, "'");
}
