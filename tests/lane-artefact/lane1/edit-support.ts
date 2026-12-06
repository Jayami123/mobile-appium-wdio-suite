import { browser } from "@wdio/globals";
import { byDescription, byText, visibleNames } from "../../../src/mobile/artefact/nodes.js";
import { largestInnerNode, parseBounds } from "../../../src/mobile/artefact/probe-nodes.js";
import { waitReady } from "../../../src/mobile/ready.js";

/**
 * Element-API helpers for the lane-1 edit cases. Controls are found by exact text or content description, never by the
 * clickable flag (Compose labels are not flagged clickable: the first discovery missed every editor control that way) and never
 * by index. Each helper has an explicit wait limit.
 */

/** Waits (at most `limitMs`) for a node whose text, else description, is `name`, and returns a selector that matches it. */
export async function waitForName(name: string, limitMs: number): Promise<string> {
  return waitReady(
    browser,
    async () => {
      for (const selector of [byText(name), byDescription(name)]) {
        if ((await browser.$$(selector)).length > 0) return selector;
      }
      return false;
    },
    { what: `"${name}" on screen`, timeoutMs: limitMs },
  );
}

/** Waits for the control by name, then clicks it. The element API, scoped by the exact name. Limit: `limitMs`. */
export async function tapByName(name: string, limitMs: number): Promise<void> {
  const selector = await waitForName(name, limitMs);
  const found = await browser.$$(selector);
  const target = found[0];
  if (target === undefined) throw new Error(`"${name}" vanished before the click`);
  await target.click();
}

/** The names on screen, from one page-source read. */
export async function namesNow(): Promise<string[]> {
  return visibleNames(await browser.getPageSource());
}

/**
 * Taps the middle of the page canvas, found as the largest node smaller than 95 % of the window (observed:
 * `[165,254][320,476]` in run 47612285793, discovery e2). A DEVIATION from the element API, recorded in the case log: the page
 * canvas has no name to click, and "Tap the page where the text should go" is the app's own instruction.
 */
export async function tapPageCanvas(log: (line: string) => void): Promise<void> {
  const size = await browser.getWindowSize();
  const anchor = largestInnerNode(await browser.getPageSource(), size.width * size.height);
  const bounds = anchor === undefined ? undefined : parseBounds(anchor.bounds);
  if (anchor === undefined || bounds === undefined) throw new Error("no page canvas found to anchor the tap");
  log(`deviation: tap anchored to the page canvas ${anchor.bounds} (no element-API form)`);
  await browser.execute("mobile: clickGesture", {
    x: Math.round((bounds.left + bounds.right) / 2),
    y: Math.round((bounds.top + bounds.bottom) / 2),
  });
}

/** The edit fields on screen now: their count and texts. */
export async function editTexts(): Promise<string[]> {
  const fields = await browser.$$("android.widget.EditText");
  const texts: string[] = [];
  for (const field of fields) texts.push(await field.getText());
  return texts;
}
