import { deflateRawSync, inflateRawSync } from "node:zlib";

/**
 * A small dependency-free zip writer and checker for the Artefact lane fixtures (OOXML files). The writer is
 * byte-for-byte reproducible: fixed DOS time and date, entries in the order given. The checker is a guard classifier: it
 * answers "valid" only when every structure it reads is consistent, and "invalid" on any doubt (zip64, a bad CRC, an
 * entry that does not inflate to its stated size, a directory that runs past the file).
 */

export interface ZipEntryInput {
  readonly name: string;
  readonly data: Buffer;
  /** "deflate" (default) or "store". */
  readonly method?: "deflate" | "store";
}

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) === 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 (IEEE), as the zip format uses it. Checked against the known value of "123456789" in the unit test. */
export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** 1980-01-01 00:00:00 in DOS time and date, so the output never depends on the clock. */
const DOS_TIME = 0;
const DOS_DATE = 0x21;

export function writeZip(entries: readonly ZipEntryInput[]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const method = entry.method === "store" ? 0 : 8;
    const body = method === 0 ? entry.data : deflateRawSync(entry.data, { level: 9 });
    const crc = crc32(entry.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, name, body);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(20, 4);
    dir.writeUInt16LE(20, 6);
    dir.writeUInt16LE(0, 8);
    dir.writeUInt16LE(method, 10);
    dir.writeUInt16LE(DOS_TIME, 12);
    dir.writeUInt16LE(DOS_DATE, 14);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(body.length, 20);
    dir.writeUInt32LE(entry.data.length, 24);
    dir.writeUInt16LE(name.length, 28);
    dir.writeUInt32LE(offset, 42);
    central.push(dir, name);
    offset += local.length + name.length + body.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

export interface ZipEntryInfo {
  readonly name: string;
  readonly method: number;
  readonly crc: number;
  readonly compressedSize: number;
  readonly size: number;
  /** Offset of the entry's compressed data in the file. */
  readonly dataOffset: number;
}

export type ZipParse =
  { readonly ok: true; readonly entries: readonly ZipEntryInfo[] } | { readonly ok: false; readonly reason: string };

const fail = (reason: string): ZipParse => ({ ok: false, reason });

/** Reads the central directory. Structure only: no entry is inflated here. Never throws. */
export function parseZip(buf: Buffer): ZipParse {
  try {
    if (buf.length < 22) return fail("shorter than an end-of-directory record");
    const lowest = Math.max(0, buf.length - 22 - 0xffff);
    let eocd = -1;
    for (let at = buf.length - 22; at >= lowest; at--) {
      if (buf.readUInt32LE(at) === 0x06054b50) {
        eocd = at;
        break;
      }
    }
    if (eocd === -1) return fail("no end-of-directory record");
    const count = buf.readUInt16LE(eocd + 10);
    const dirSize = buf.readUInt32LE(eocd + 12);
    const dirOffset = buf.readUInt32LE(eocd + 16);
    if (count === 0xffff || dirSize === 0xffffffff || dirOffset === 0xffffffff) return fail("zip64 is not accepted");
    if (count === 0) return fail("no entries");
    if (dirOffset + dirSize > eocd) return fail("the directory runs past the end record");
    const entries: ZipEntryInfo[] = [];
    let at = dirOffset;
    for (let i = 0; i < count; i++) {
      if (at + 46 > eocd) return fail("directory entry past the directory");
      if (buf.readUInt32LE(at) !== 0x02014b50) return fail("bad directory entry signature");
      const method = buf.readUInt16LE(at + 10);
      const crc = buf.readUInt32LE(at + 16);
      const compressedSize = buf.readUInt32LE(at + 20);
      const size = buf.readUInt32LE(at + 24);
      const nameLen = buf.readUInt16LE(at + 28);
      const extraLen = buf.readUInt16LE(at + 30);
      const commentLen = buf.readUInt16LE(at + 32);
      const localAt = buf.readUInt32LE(at + 42);
      const name = buf.toString("utf8", at + 46, at + 46 + nameLen);
      at += 46 + nameLen + extraLen + commentLen;
      if (localAt + 30 > dirOffset) return fail(`local header of ${name} is outside the file body`);
      if (buf.readUInt32LE(localAt) !== 0x04034b50) return fail(`bad local header signature for ${name}`);
      const dataOffset = localAt + 30 + buf.readUInt16LE(localAt + 26) + buf.readUInt16LE(localAt + 28);
      if (dataOffset + compressedSize > dirOffset) return fail(`data of ${name} runs past the file body`);
      entries.push({ name, method, crc, compressedSize, size, dataOffset });
    }
    if (at > eocd) return fail("directory longer than its stated size");
    return { ok: true, entries };
  } catch (error) {
    return fail(`unreadable: ${error instanceof Error ? error.message : "error"}`);
  }
}

/** The bytes of one entry, inflated and CRC-checked. Undefined when the entry is absent or anything is inconsistent. */
export function readZipEntry(buf: Buffer, name: string, maxBytes = 64 * 1024 * 1024): Buffer | undefined {
  const parsed = parseZip(buf);
  if (!parsed.ok) return undefined;
  const entry = parsed.entries.find((e) => e.name === name);
  if (entry === undefined || entry.size > maxBytes) return undefined;
  return inflateEntry(buf, entry, maxBytes);
}

function inflateEntry(buf: Buffer, entry: ZipEntryInfo, maxBytes: number): Buffer | undefined {
  try {
    const raw = buf.subarray(entry.dataOffset, entry.dataOffset + entry.compressedSize);
    let data: Buffer;
    if (entry.method === 0) data = Buffer.from(raw);
    else if (entry.method === 8) data = inflateRawSync(raw, { maxOutputLength: Math.max(1, maxBytes) });
    else return undefined;
    if (data.length !== entry.size) return undefined;
    if (crc32(data) !== entry.crc) return undefined;
    return data;
  } catch {
    return undefined;
  }
}

export interface ZipVerdict {
  readonly valid: boolean;
  readonly reason: string;
  readonly entries: readonly string[];
}

/**
 * True only when the file is a well-formed zip: a directory that fits the file, every local header in place, and every
 * entry that inflates to its stated size with the stated CRC. An entry larger than `maxEntryBytes` is not inflated and
 * counts as invalid (the cautious answer).
 */
export function checkZip(buf: Buffer, maxEntryBytes = 64 * 1024 * 1024): ZipVerdict {
  const parsed = parseZip(buf);
  if (!parsed.ok) return { valid: false, reason: parsed.reason, entries: [] };
  for (const entry of parsed.entries) {
    if (entry.size > maxEntryBytes) {
      return { valid: false, reason: `${entry.name} is larger than the check limit`, entries: [] };
    }
    if (inflateEntry(buf, entry, maxEntryBytes) === undefined) {
      return { valid: false, reason: `${entry.name} does not inflate to its stated size and CRC`, entries: [] };
    }
  }
  return { valid: true, reason: "ok", entries: parsed.entries.map((e) => e.name) };
}
