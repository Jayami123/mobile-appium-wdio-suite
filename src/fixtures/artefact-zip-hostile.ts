import { inflateRawSync } from "node:zlib";
import { buildDocx } from "./artefact-ooxml.js";
import { writeZip, type ZipEntryInput } from "./artefact-zip.js";

/**
 * Hostile zip STRUCTURE inside a .docx (lane 4, P3-AF-ZIP-001). Only structure varies: the names, the entry count, the
 * declared sizes and the offsets. The engine reads an entry by name from the central directory, in memory
 * (engine/crates/create/src/office/zip.rs: 10,000 entries at :10, 64 MiB per entry at :12, 256 MiB in total at :14, the
 * entry count check at :81, the running budget at :148). Zip bombs by size are BUG-001 and are not built here.
 *
 * The patches below write little-endian fields of the central directory (46-byte records, the layout of writeZip in
 * artefact-zip.ts): uncompressed size at +24, name length at +28, local header offset at +42.
 */

const CENTRAL_SIG = 0x02014b50;
const CENTRAL_FIXED = 46;

export type ZipHostileKind =
  "overlapping-headers" | "ten-thousand-entries" | "declared-size-far-above" | "hostile-names";
export const ZIP_HOSTILE_KINDS: readonly ZipHostileKind[] = [
  "overlapping-headers",
  "ten-thousand-entries",
  "declared-size-far-above",
  "hostile-names",
];

/** The names of the case list: a parent-directory walk and an absolute path. Neither is ever written to disk by design. */
export const HOSTILE_NAMES = ["../../x", "/abs/p3-probe-x"] as const;
/** The entry count of the case list: one above the engine's cap of 10,000. */
export const ENTRY_COUNT = 10_001;
/** A declared uncompressed size far above anything real (1 GiB; the engine's per-entry budget is 64 MiB). */
export const DECLARED_BYTES = 0x3fffffff;

/** The central directory records of a zip made by writeZip: each record's offset in the buffer. */
export function centralRecords(zip: Buffer): number[] {
  const found: number[] = [];
  let at = zip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  while (at !== -1) {
    if (zip.readUInt32LE(at) !== CENTRAL_SIG) throw new Error("centralRecords: bad signature");
    found.push(at);
    const nameLen = zip.readUInt16LE(at + 28);
    const extraLen = zip.readUInt16LE(at + 30);
    const commentLen = zip.readUInt16LE(at + 32);
    at += CENTRAL_FIXED + nameLen + extraLen + commentLen;
    if (at + 4 > zip.length || zip.readUInt32LE(at) !== CENTRAL_SIG) break;
  }
  return found;
}

/** Returns a copy of `zip` where the record at index `index` has its local header offset set to `offset`. */
export function withLocalOffset(zip: Buffer, index: number, offset: number): Buffer {
  const out = Buffer.from(zip);
  const at = centralRecords(out)[index];
  if (at === undefined) throw new Error("withLocalOffset: no such record");
  out.writeUInt32LE(offset, at + 42);
  return out;
}

/** Returns a copy of `zip` where the record at `index` declares `size` uncompressed bytes. */
export function withDeclaredSize(zip: Buffer, index: number, size: number): Buffer {
  const out = Buffer.from(zip);
  const at = centralRecords(out)[index];
  if (at === undefined) throw new Error("withDeclaredSize: no such record");
  out.writeUInt32LE(size, at + 24);
  return out;
}

/** The names of the central records, in order. */
function namesOf(zip: Buffer): string[] {
  return centralRecords(zip).map((at) => {
    const len = zip.readUInt16LE(at + 28);
    return zip.subarray(at + CENTRAL_FIXED, at + CENTRAL_FIXED + len).toString("utf8");
  });
}

/** Re-reads the entries of a zip made by writeZip (name and inflated data), so that a builder can add to it. */
function entriesOf(zip: Buffer): ZipEntryInput[] {
  return centralRecords(zip).map((at) => {
    const nameLen = zip.readUInt16LE(at + 28);
    const name = zip.subarray(at + CENTRAL_FIXED, at + CENTRAL_FIXED + nameLen).toString("utf8");
    const method = zip.readUInt16LE(at + 10);
    const compressedSize = zip.readUInt32LE(at + 20);
    const localAt = zip.readUInt32LE(at + 42);
    const localNameLen = zip.readUInt16LE(localAt + 26);
    const localExtraLen = zip.readUInt16LE(localAt + 28);
    const dataAt = localAt + 30 + localNameLen + localExtraLen;
    const stored = zip.subarray(dataAt, dataAt + compressedSize);
    const data = method === 0 ? Buffer.from(stored) : inflateRawSync(stored);
    return { name, data, method: method === 0 ? "store" : "deflate" };
  });
}

/** The control: a valid docx, built by artefact-ooxml. Must convert. */
export function controlZipDocx(): Buffer {
  return buildDocx(["ARTEFACT ZIP CONTROL"]);
}

/**
 * A docx-shaped zip where the second entry's central record points at the first entry's local header: its data is read
 * from the wrong place and its name does not match what the header says.
 */
export function overlappingHeadersDocx(): Buffer {
  const zip = buildDocx(["ARTEFACT OVERLAP"]);
  if (centralRecords(zip).length < 2) throw new Error("overlappingHeadersDocx: need two entries");
  return withLocalOffset(zip, 1, 0);
}

/** A docx with 10,001 entries: the three real parts of a valid docx, then filler parts under customXml/. */
export function tenThousandEntryDocx(): Buffer {
  const real = entriesOf(buildDocx(["ARTEFACT MANY"]));
  const filler: ZipEntryInput[] = [];
  for (let i = 0; filler.length + real.length < ENTRY_COUNT; i++) {
    filler.push({ name: `customXml/item${String(i)}.xml`, data: Buffer.from(`<a>${String(i)}</a>`, "utf8") });
  }
  return writeZip([...real, ...filler]);
}

/** A docx whose word/document.xml declares 1 GiB while its stored data is a few hundred bytes. */
export function declaredSizeDocx(): Buffer {
  const zip = buildDocx(["ARTEFACT DECLARED"]);
  const index = namesOf(zip).indexOf("word/document.xml");
  if (index === -1) throw new Error("declaredSizeDocx: no word/document.xml");
  return withDeclaredSize(zip, index, DECLARED_BYTES);
}

/** A docx with two extra parts whose names are a parent-directory walk and an absolute path. */
export function hostileNamesDocx(): Buffer {
  const extra: ZipEntryInput[] = HOSTILE_NAMES.map((name) => ({ name, data: Buffer.from("P3PROBE", "utf8") }));
  return writeZip([...entriesOf(buildDocx(["ARTEFACT NAMES"])), ...extra]);
}

export function zipHostileDocx(kind: ZipHostileKind): Buffer {
  switch (kind) {
    case "overlapping-headers":
      return overlappingHeadersDocx();
    case "ten-thousand-entries":
      return tenThousandEntryDocx();
    case "declared-size-far-above":
      return declaredSizeDocx();
    case "hostile-names":
      return hostileNamesDocx();
  }
}
