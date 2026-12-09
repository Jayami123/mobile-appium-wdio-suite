import { expectedPageHeight, findPageRect, type PageRect } from "./link-geometry.js";

/**
 * Waits until the PDF page can be measured in a screenshot before a link is tapped (P3-AF-PDFACT-001). The viewer's
 * transient title chip can stretch across the full width for a few seconds after the viewer opens, cover the edge
 * columns that findPageRect reads, and make a valid page measure short. The chip fades by itself, so the page is measured
 * again, in fixed steps, until the measured height agrees with the full-width layout. No tap happens here.
 *
 * The screenshot getter, the measure function and the clock are parameters, so the loop is unit-tested without a device
 * (page-settle.test.ts).
 */

/** The longest wait for the page to settle. */
export const SETTLE_TIMEOUT_MS = 8_000;
/** The gap between two screenshots. */
export const SETTLE_STEP_MS = 500;
/** The cross-check of link-geometry.ts: the measured height may differ from the full-width layout by this much, no more. */
export const HEIGHT_TOLERANCE_PX = 2;

export interface PageClock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const systemClock: PageClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** A measured page is valid when its height agrees with the full-width layout for its own width, within 2 px. */
export function isValidPage(page: PageRect): boolean {
  return Math.abs(page.height - expectedPageHeight(page.width)) <= HEIGHT_TOLERANCE_PX;
}

export interface SettledPage {
  readonly page: PageRect;
  /** The screenshot the page was measured in. */
  readonly png: Uint8Array;
  /** How many screenshots were taken, the last one included. */
  readonly attempts: number;
}

export interface SettleOptions {
  readonly timeoutMs?: number;
  readonly stepMs?: number;
  readonly clock?: PageClock;
  readonly measure?: (png: Uint8Array) => PageRect | undefined;
  /** Called after every screenshot, with the attempt number and what was measured (undefined when nothing was found). */
  readonly onAttempt?: (attempt: number, page: PageRect | undefined) => void;
}

/** The page did not settle in time. Carries the last measurement and the last screenshot, for the evidence folder. */
export class PageUnsettledError extends Error {
  readonly attempts: number;
  readonly lastPage: PageRect | undefined;
  readonly lastPng: Uint8Array | undefined;

  constructor(attempts: number, lastPage: PageRect | undefined, lastPng: Uint8Array | undefined) {
    const measured =
      lastPage === undefined
        ? "no page region was found"
        : `last measured top ${String(lastPage.top)} height ${String(lastPage.height)} (width ${String(lastPage.width)}, expected ${expectedPageHeight(lastPage.width).toFixed(1)})`;
    super(
      `the measured page height disagrees with the full-width layout by more than 2 px (harness): ${measured} after ${String(attempts)} attempt(s)`,
    );
    this.name = "PageUnsettledError";
    this.attempts = attempts;
    this.lastPage = lastPage;
    this.lastPng = lastPng;
  }
}

/**
 * Takes a screenshot, measures the page, and repeats every `stepMs` until the measurement is valid. The first screenshot
 * is taken at once. Screenshots are taken while the elapsed time is below `timeoutMs`, and the last one is taken at
 * exactly `timeoutMs`: with the defaults that is 17 attempts from 0 ms to 8000 ms. A screenshot the device refuses
 * (undefined) counts as an attempt and is not measured. Rejects with PageUnsettledError when no attempt is valid.
 */
export async function waitForSettledPage(
  getShot: () => Promise<Uint8Array | undefined>,
  options: SettleOptions = {},
): Promise<SettledPage> {
  const timeoutMs = options.timeoutMs ?? SETTLE_TIMEOUT_MS;
  const stepMs = options.stepMs ?? SETTLE_STEP_MS;
  const clock = options.clock ?? systemClock;
  const measure = options.measure ?? findPageRect;
  const start = clock.now();
  let attempts = 0;
  let lastPage: PageRect | undefined;
  let lastPng: Uint8Array | undefined;
  for (;;) {
    attempts += 1;
    const png = await getShot();
    if (png !== undefined) {
      lastPng = png;
      const page = measure(png);
      lastPage = page;
      options.onAttempt?.(attempts, page);
      if (page !== undefined && isValidPage(page)) return { page, png, attempts };
    } else {
      options.onAttempt?.(attempts, undefined);
    }
    if (clock.now() - start >= timeoutMs) throw new PageUnsettledError(attempts, lastPage, lastPng);
    await clock.sleep(stepMs);
  }
}
