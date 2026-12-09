import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { buildPermsPdf, fileKey, ID_BYTES, objectKey, PERMS_NO_COPY, rc4, userValue } from "./artefact-perms.js";

const TEXT = "P3SENTINEL9004";

/** The hex value of a /O or /U entry in the Encrypt dictionary. */
function hexEntry(text: string, key: "O" | "U"): Buffer {
  const m = new RegExp(`/${key} <([0-9a-f]+)>`).exec(text);
  return Buffer.from(m?.[1] ?? "", "hex");
}

void describe("rc4", () => {
  void it("matches the published test vector (Key, Plaintext)", () => {
    assert.equal(rc4(Buffer.from("Key"), Buffer.from("Plaintext")).toString("hex"), "bbf316e8d940af0ad3");
  });

  void it("is its own inverse", () => {
    const data = Buffer.from("round trip through the stream cipher");
    assert.deepEqual(rc4(Buffer.from("k3y"), rc4(Buffer.from("k3y"), data)), data);
  });
});

void describe("buildPermsPdf", () => {
  const pdf = buildPermsPdf(TEXT);
  const text = pdf.toString("latin1");
  const perms = Number(/\/P (-?\d+)/.exec(text)?.[1]);
  const o = hexEntry(text, "O");
  const u = hexEntry(text, "U");
  const fk = fileKey("", o, perms, ID_BYTES);

  void it("declares the standard handler, revision 3, 128-bit", () => {
    assert.ok(text.includes("/Filter /Standard /V 2 /R 3 /Length 128"));
    assert.ok(text.includes("/Encrypt 6 0 R"));
  });

  void it("has /O and /U of 32 bytes each", () => {
    assert.equal(o.length, 32);
    assert.equal(u.length, 32);
  });

  void it("clears the copy bit (16) and keeps printing (4)", () => {
    assert.equal(perms, PERMS_NO_COPY);
    assert.equal(perms & 16, 0);
    assert.notEqual(perms & 4, 0);
  });

  void it("derives a key from the empty user password that reproduces /U (algorithms 4 and 5)", () => {
    assert.equal(fk.length, 16);
    assert.deepEqual(userValue(fk, ID_BYTES).subarray(0, 16), u.subarray(0, 16));
  });

  void it("does not put the sentinel text in the file in the clear", () => {
    assert.equal(pdf.includes(Buffer.from(TEXT, "latin1")), false);
  });

  void it("decrypts the content stream back to the plain text with the object key", () => {
    const streamStart = pdf.indexOf("stream\n", pdf.indexOf("4 0 obj")) + "stream\n".length;
    const length = Number(/4 0 obj\n<< \/Length (\d+) >>/.exec(text)?.[1]);
    const cipher = pdf.subarray(streamStart, streamStart + length);
    const plain = rc4(objectKey(fk, 4, 0), cipher).toString("latin1");
    assert.equal(plain, `BT /F1 64 Tf 40 380 Td (${TEXT}) Tj ET\n`);
  });

  void it("has xref offsets that point at each object header", () => {
    const xrefAt = Number(/startxref\n(\d+)\n/.exec(text)?.[1]);
    const lines = text.slice(xrefAt).split("\n");
    assert.equal(lines[0], "xref");
    for (let n = 1; n <= 6; n++) {
      const offset = Number((lines[2 + n] ?? "").slice(0, 10));
      assert.equal(pdf.subarray(offset, offset + `${String(n)} 0 obj`.length).toString("latin1"), `${String(n)} 0 obj`);
    }
  });

  void it("refuses text outside the plain set", () => {
    assert.throws(() => buildPermsPdf("bad (text)"), /plain set/);
  });
});
