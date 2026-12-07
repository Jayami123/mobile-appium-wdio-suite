import { nodeAttributes } from "./mask-audit.js";

/**
 * The button label of the error alert in one page source. The alert's accept button is the node with resource-id
 * AcceptAlertButton (screens.ts BW.alertOkay); its label is the node's own content-desc, or its text when there is none.
 * The label is read from the same dump the tap is made from, so it is never guessed (lane 3 SYNC-002 dismisses with it).
 * Returns undefined when the page has no accept button.
 */
export function alertButtonLabel(xml: string): string | undefined {
  for (const node of nodeAttributes(xml)) {
    if (node["resource-id"] !== "AcceptAlertButton") continue;
    const desc = node["content-desc"] ?? "";
    if (desc !== "") return desc;
    const text = node["text"] ?? "";
    return text !== "" ? text : undefined;
  }
  return undefined;
}
