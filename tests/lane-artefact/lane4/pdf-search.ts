// Lane 4 shared helpers (permanent). Used by the case specs and by the discovery specs under disc/.
import { inflateSync } from "node:zlib";

/**
 * Discovery helper: does a needle occur in a PDF's text? The raw bytes are searched first; then every stream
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
