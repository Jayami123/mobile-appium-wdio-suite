import { decodePng } from "./png-stats.js";

/**
 * Geometry for the link-tap discovery (P3-AF-PDFACT-001, lane 3 phase A). The viewer exposes no accessibility node for
 * the PDF page itself, so the page is measured in the screenshot and each annotation rect is mapped onto it. Pure
 * functions over PNG bytes and numbers; the spec does the device I/O and writes the notes.
 */

/** The MediaBox of the link fixture (src/fixtures/artefact-links.ts), in PDF points. */
export const PDF_WIDTH = 612;
export const PDF_HEIGHT = 792;

/** A channel value at or above this counts as white. Page paper in the viewer is 255; the header band is light blue. */
const WHITE_FLOOR = 250;

export interface PageRect {
  /** Screen pixels: the left edge of the page, the top edge, and the size. */
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  /** How the rect was found. Only "screenshot-white-band" exists (the edge-column white band); no layout rule is used. */
  readonly method: "screenshot-white-band";
}

export interface TapPoint {
  readonly x: number;
  readonly y: number;
  /** True when the tap point lies on the measured page. A tap outside the page is never sent. */
  readonly inside: boolean;
}

/** The height the page must have for a full-width page of this width: width * 792 / 612. */
export function expectedPageHeight(width: number): number {
  return (width * PDF_HEIGHT) / PDF_WIDTH;
}

/**
 * Finds the page in a screenshot: the longest run of consecutive rows whose two EDGE pixels are both white. The edge
 * columns are x = 1 and x = width - 2: the page's margins are white, while the page text and the floating title chip
 * sit away from the edges, so neither can split the band. The earlier rule, at least 20% of each row white, measured
 * top 106, height 383 on the failing pdfact runs instead of top 75, height 414, because the title chip and the text
 * cut the rows at the top of the page below the threshold. The run's start and height give the
 * page's top and height; the white pixels of its middle row give the left and width. Undefined when no such run exists,
 * so a caller never taps a guessed region.
 *
 * Rows outside the page can also have white edges (the home card behind the viewer), so the run must be contiguous.
 * The caller cross-checks the height against the full-width layout (see expectedPageHeight) and does not tap when they
 * disagree.
 */
export function findPageRect(png: Uint8Array): PageRect | undefined {
  const { width, height, channels, data } = decodePng(png);
  const isWhite = (x: number, y: number): boolean => {
    const at = (y * width + x) * channels;
    for (let c = 0; c < Math.min(channels, 3); c += 1) if ((data[at + c] ?? 0) < WHITE_FLOOR) return false;
    return true;
  };
  if (width < 3) return undefined;
  const leftEdge = 1;
  const rightEdge = width - 2;
  let bestStart = -1;
  let bestLength = 0;
  let runStart = -1;
  for (let y = 0; y <= height; y += 1) {
    const isPage = y < height && isWhite(leftEdge, y) && isWhite(rightEdge, y);
    if (isPage) {
      if (runStart < 0) runStart = y;
    } else if (runStart >= 0) {
      const length = y - runStart;
      if (length > bestLength) {
        bestLength = length;
        bestStart = runStart;
      }
      runStart = -1;
    }
  }
  if (bestStart < 0) return undefined;
  const middle = bestStart + Math.floor(bestLength / 2);
  let left = -1;
  let right = -1;
  for (let x = 0; x < width; x += 1) {
    if (!isWhite(x, middle)) continue;
    if (left < 0) left = x;
    right = x;
  }
  if (left < 0) return undefined;
  return { left, top: bestStart, width: right - left + 1, height: bestLength, method: "screenshot-white-band" };
}

/**
 * Maps the centre of an annotation rect (PDF points, origin bottom left) onto the measured page (screen pixels, origin
 * top left). x scales by the page width over 612, y by the page height over 792 and is flipped.
 */
export function linkTapPoint(page: PageRect, rect: readonly [number, number, number, number]): TapPoint {
  const cx = (rect[0] + rect[2]) / 2;
  const cy = (rect[1] + rect[3]) / 2;
  const x = page.left + (cx * page.width) / PDF_WIDTH;
  const y = page.top + ((PDF_HEIGHT - cy) * page.height) / PDF_HEIGHT;
  const inside = x >= page.left && x <= page.left + page.width && y >= page.top && y <= page.top + page.height;
  return { x: Math.round(x), y: Math.round(y), inside };
}
