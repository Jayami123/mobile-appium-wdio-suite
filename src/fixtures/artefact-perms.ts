import { createHash } from "node:crypto";

/**
 * A one-page PDF with the standard security handler, revision 3 (RC4, 128-bit, V2), an EMPTY user password, an owner
 * password, and a permissions value with the copy bit (bit 5, value 16) cleared (lane 4, P3-AF-LEAK-002 control).
 * Printing stays allowed (bit 3). The algorithms are the ones of ISO 32000-1 section 7.6.3: algorithm 2 (file key),
 * algorithm 3 (the /O value), algorithms 4 and 5 (the /U value, revision 3), and algorithm 1 (the per-object key). MD5 is
 * node's; RC4 is written here (node's OpenSSL may not provide it) and is checked against the published test vector.
 *
 * Only the content stream is encrypted, as the standard handler does for every string and stream. The Encrypt dictionary,
 * the trailer and the /ID are not. Nothing here is a product file: the bytes are built by this code at run time.
 */

/** The 32-byte padding string of algorithm 2 (ISO 32000-1 7.6.3.3). */
export const PAD = Buffer.from("28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A", "hex");

/** The permissions value: all bits set (-4) with the copy bit (16) cleared, so print and the rest stay allowed. */
export const PERMS_NO_COPY = -4 & ~16;

export const ID_BYTES = createHash("md5").update("p3-probe-perms-id").digest();

/** RC4 (the stream cipher of the revision 3 handler). Symmetric: the same call encrypts and decrypts. */
export function rc4(key: Uint8Array, data: Uint8Array): Buffer {
  if (key.length === 0) throw new Error("rc4: empty key");
  const s = new Uint8Array(256);
  for (let i = 0; i < 256; i++) s[i] = i;
  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j + (s[i] ?? 0) + (key[i % key.length] ?? 0)) & 0xff;
    const t = s[i] ?? 0;
    s[i] = s[j] ?? 0;
    s[j] = t;
  }
  const out = Buffer.alloc(data.length);
  let a = 0;
  let b = 0;
  for (let k = 0; k < data.length; k++) {
    a = (a + 1) & 0xff;
    b = (b + (s[a] ?? 0)) & 0xff;
    const t = s[a] ?? 0;
    s[a] = s[b] ?? 0;
    s[b] = t;
    out[k] = (data[k] ?? 0) ^ (s[((s[a] ?? 0) + (s[b] ?? 0)) & 0xff] ?? 0);
  }
  return out;
}

const md5 = (...parts: Uint8Array[]): Buffer => {
  const h = createHash("md5");
  for (const p of parts) h.update(p);
  return h.digest();
};

/** Algorithm 2: the file encryption key (revision 3, 128-bit). */
export function fileKey(userPassword: string, o: Uint8Array, perms: number, id: Uint8Array): Buffer {
  const padded = padPassword(userPassword);
  const p = Buffer.alloc(4);
  p.writeInt32LE(perms, 0);
  let h = md5(padded, o, p, id);
  for (let i = 0; i < 50; i++) h = md5(h.subarray(0, 16));
  return h.subarray(0, 16);
}

/** Algorithm 3: the /O value for an owner password and a user password. */
export function ownerValue(ownerPassword: string, userPassword: string): Buffer {
  let h = md5(padPassword(ownerPassword));
  for (let i = 0; i < 50; i++) h = md5(h);
  const key = h.subarray(0, 16);
  let out: Buffer = rc4(key, padPassword(userPassword));
  for (let i = 1; i <= 19; i++) out = rc4(xorKey(key, i), out);
  return out;
}

/** Algorithms 4 and 5: the /U value for revision 3 (the 16-byte check value, padded to 32 bytes). */
export function userValue(key: Uint8Array, id: Uint8Array): Buffer {
  let out: Buffer = rc4(key, md5(PAD, id));
  for (let i = 1; i <= 19; i++) out = rc4(xorKey(key, i), out);
  return Buffer.concat([out, Buffer.alloc(16)]);
}

/** Algorithm 1: the key of one object, from the file key and its number and generation. */
export function objectKey(fk: Uint8Array, num: number, gen: number): Buffer {
  const tail = Buffer.alloc(5);
  tail.writeUIntLE(num, 0, 3);
  tail.writeUInt16LE(gen, 3);
  return md5(fk, tail).subarray(0, Math.min(fk.length + 5, 16));
}

/** The one-page PDF, with the content stream encrypted for object 4. */
export function buildPermsPdf(text: string, userPassword = "", ownerPassword = "p3-owner-probe"): Buffer {
  if (!/^[A-Za-z0-9 -]+$/.test(text)) throw new Error("buildPermsPdf: text outside the plain set");
  const o = ownerValue(ownerPassword, userPassword);
  const fk = fileKey(userPassword, o, PERMS_NO_COPY, ID_BYTES);
  const u = userValue(fk, ID_BYTES);
  const plain = Buffer.from(`BT /F1 64 Tf 40 380 Td (${text}) Tj ET\n`, "latin1");
  const cipher = rc4(objectKey(fk, 4, 0), plain);
  const hex = (b: Uint8Array): string => `<${Buffer.from(b).toString("hex")}>`;
  const objects: Buffer[] = [
    Buffer.from("<< /Type /Catalog /Pages 2 0 R >>", "latin1"),
    Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "latin1"),
    Buffer.from(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
      "latin1",
    ),
    Buffer.concat([
      Buffer.from(`<< /Length ${String(cipher.length)} >>\nstream\n`, "latin1"),
      cipher,
      Buffer.from("\nendstream", "latin1"),
    ]),
    Buffer.from("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>", "latin1"),
    Buffer.from(
      `<< /Filter /Standard /V 2 /R 3 /Length 128 /P ${String(PERMS_NO_COPY)} /O ${hex(o)} /U ${hex(u)} >>`,
      "latin1",
    ),
  ];
  const head = Buffer.from("%PDF-1.4\n", "latin1");
  const offsets: number[] = [];
  let at = head.length;
  const bodies: Buffer[] = objects.map((object, index) => {
    offsets.push(at);
    const piece = Buffer.concat([
      Buffer.from(`${String(index + 1)} 0 obj\n`, "latin1"),
      object,
      Buffer.from("\nendobj\n", "latin1"),
    ]);
    at += piece.length;
    return piece;
  });
  const xrefAt = at;
  const entries = offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  const tail =
    `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n${entries}` +
    `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R /Encrypt 6 0 R /ID [${hex(ID_BYTES)} ${hex(ID_BYTES)}] >>\n` +
    `startxref\n${String(xrefAt)}\n%%EOF\n`;
  return Buffer.concat([head, ...bodies, Buffer.from(tail, "latin1")]);
}

function padPassword(password: string): Buffer {
  const bytes = Buffer.from(password, "latin1").subarray(0, 32);
  return Buffer.concat([bytes, PAD]).subarray(0, 32);
}

function xorKey(key: Uint8Array, value: number): Buffer {
  return Buffer.from(Array.from(key, (b) => b ^ value));
}
