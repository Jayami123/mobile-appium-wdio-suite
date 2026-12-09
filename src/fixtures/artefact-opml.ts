/**
 * Hostile OPML files for the mind-map tokenizer (lane 4, P3-AF-REDOS-001). The regular expressions in the app are
 * android/app/src/main/java/com/chethan616/clearpdf/ui/notes/MindMap.kt:289 (`<title>(.*?)</title>`, dot matches
 * newlines, over the whole file) and :293 (`<(/?)outline\b([^>]*?)(/?)>`). The two variants below leave each match
 * without its end, so every start position scans to the end of the file: quadratic in the file size by source reading.
 *
 * The bytes are exact: `size` is the length in bytes. Only ASCII is written, so byte and character counts agree. No
 * footer is written: a closing tag would end the match early.
 */

export type OpmlVariant = "outline-no-close" | "title-no-close";
export const OPML_VARIANTS: readonly OpmlVariant[] = ["outline-no-close", "title-no-close"];

/** The sizes of the case list (256 KiB, 512 KiB, 1 MiB), in bytes. The 8 MiB cap run is a separate, single use. */
export const OPML_SIZES = {
  "256k": 256 * 1024,
  "512k": 512 * 1024,
  "1m": 1024 * 1024,
  "8m": 8 * 1024 * 1024,
} as const;

// No complete <title> in the header: `find` would stop at it and the title variant would never scan the file.
const HEADER = '<?xml version="1.0" encoding="UTF-8"?><opml version="2.0"><body>';

/** The repeated unit of each variant. Neither unit contains a `>` (outline) or a `</title>` (title). */
const UNIT: Record<OpmlVariant, string> = {
  "outline-no-close": "<outline ",
  "title-no-close": "<title>",
};

/**
 * A file of exactly `size` bytes: the header, then the repeated unit cut at the size.
 */
export function buildOpml(variant: OpmlVariant, size: number): Buffer {
  if (!Number.isInteger(size) || size < HEADER.length + 1) throw new Error("buildOpml: size too small");
  const unit = UNIT[variant];
  const room = size - HEADER.length;
  const body = unit.repeat(Math.ceil(room / unit.length)).slice(0, room);
  const text = HEADER + body;
  if (Buffer.byteLength(text, "utf8") !== size) throw new Error("buildOpml: size mismatch");
  return Buffer.from(text, "utf8");
}

/** True when the bytes of the variant hold no `>` after the header (outline) or no `</title>` (title). */
export function hasNoEnd(variant: OpmlVariant, bytes: Buffer): boolean {
  const text = bytes.toString("utf8");
  const tail = text.slice(HEADER.length);
  return variant === "outline-no-close" ? !tail.includes(">") : !tail.includes("</title>");
}
