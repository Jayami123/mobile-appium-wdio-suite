// Lane 4 shared helpers, used by the case specs.
import { inflateSync } from "node:zlib";

/**
 * Does a needle occur in a PDF's text? The raw bytes are searched first; then every stream
 * between `stream` and `endstream` is inflated (FlateDecode, the usual case) and searched too. A stream that does not
 * inflate is skipped and counted. The answer is "found" or "not found", with the counts, never the document text.
 */
export interface SearchResult {
  readonly found: boolean;
  readonly where: "raw" | "inflated" | "none";
  readonly streams: number;
  readonly inflated: number;
  readonly skipped: number;
}

export function searchPdf(bytes: Buffer, needle: string): SearchResult {
  const target = Buffer.from(needle, "latin1");
  if (bytes.includes(target)) return { found: true, where: "raw", streams: 0, inflated: 0, skipped: 0 };
  let streams = 0;
  let inflated = 0;
  let skipped = 0;
  let at = bytes.indexOf("stream", 0, "latin1");
  while (at !== -1) {
    // "endstream" also contains "stream": only an opening keyword is a stream start
    const isEnd = at >= 3 && bytes.subarray(at - 3, at).toString("latin1") === "end";
    if (!isEnd) {
      const start = bytes[at + 6] === 0x0d ? at + 8 : at + 7;
      const end = bytes.indexOf("endstream", start, "latin1");
      if (end !== -1) {
        streams++;
        try {
          const data = inflateSync(bytes.subarray(start, end));
          inflated++;
          if (data.includes(target)) return { found: true, where: "inflated", streams, inflated, skipped };
        } catch {
          skipped++;
        }
      }
    }
    at = bytes.indexOf("stream", at + 6, "latin1");
  }
  return { found: false, where: "none", streams, inflated, skipped };
}

/**
 * The text shown by a PDF's content streams: every `(...) Tj` string of every inflated stream, in order, joined by spaces.
 * Only the simple literal form the app's PDF writer uses; an unreadable stream is skipped.
 */
export function pdfText(bytes: Buffer): string {
  const parts: string[] = [];
  let at = bytes.indexOf("stream", 0, "latin1");
  while (at !== -1) {
    const isEnd = at >= 3 && bytes.subarray(at - 3, at).toString("latin1") === "end";
    if (!isEnd) {
      const start = bytes[at + 6] === 0x0d ? at + 8 : at + 7;
      const end = bytes.indexOf("endstream", start, "latin1");
      if (end !== -1) {
        try {
          const text = inflateSync(bytes.subarray(start, end)).toString("latin1");
          for (const m of text.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)) parts.push(m[1] ?? "");
        } catch {
          // not a Flate stream: skipped
        }
      }
    }
    at = bytes.indexOf("stream", at + 6, "latin1");
  }
  return parts.join(" ");
}
