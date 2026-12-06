import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { checkZip, crc32, parseZip, readZipEntry, writeZip } from "./artefact-zip.js";

const sample = (): Buffer =>
  writeZip([
    { name: "a.txt", data: Buffer.from("hello hello hello hello") },
    { name: "b/c.bin", data: Buffer.alloc(300, 7), method: "store" },
  ]);

void describe("crc32", () => {
  void it("matches the standard check value", () => {
    assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
    assert.equal(crc32(Buffer.alloc(0)), 0);
  });
});

void describe("writeZip and checkZip", () => {
  void it("is reproducible byte for byte", () => {
    assert.ok(sample().equals(sample()));
  });

  void it("writes a zip the checker accepts, and reads an entry back", () => {
    const zip = sample();
    const verdict = checkZip(zip);
    assert.equal(verdict.valid, true);
    assert.deepEqual(verdict.entries, ["a.txt", "b/c.bin"]);
    assert.equal(readZipEntry(zip, "a.txt")?.toString("utf8"), "hello hello hello hello");
    assert.equal(readZipEntry(zip, "missing"), undefined);
  });

  void it("says invalid for an empty file, a truncated file and a wrong type", () => {
    const zip = sample();
    assert.equal(checkZip(Buffer.alloc(0)).valid, false);
    assert.equal(checkZip(zip.subarray(0, zip.length >> 1)).valid, false);
    assert.equal(checkZip(Buffer.from("%PDF-1.4\n%%EOF\n")).valid, false);
  });

  void it("says invalid when an entry's data is damaged (CRC)", () => {
    const zip = Buffer.from(sample());
    const parsed = parseZip(zip);
    assert.ok(parsed.ok);
    const entry = parsed.entries[1];
    assert.ok(entry);
    zip[entry.dataOffset + 5] = 9;
    const verdict = checkZip(zip);
    assert.equal(verdict.valid, false);
    assert.match(verdict.reason, /b\/c\.bin/);
  });

  void it("says invalid when the directory offset points past the file", () => {
    const zip = Buffer.from(sample());
    zip.writeUInt32LE(zip.length + 100, zip.length - 22 + 16);
    assert.equal(checkZip(zip).valid, false);
  });

  void it("refuses an entry larger than the check limit instead of trusting it", () => {
    const big = writeZip([{ name: "x", data: Buffer.alloc(5000, 1) }]);
    assert.equal(checkZip(big, 1000).valid, false);
    assert.equal(checkZip(big, 6000).valid, true);
  });

  void it("never throws on random bytes", () => {
    for (let seed = 1; seed < 50; seed++) {
      const bytes = Buffer.alloc(200 + seed);
      for (let i = 0; i < bytes.length; i++) bytes[i] = (i * seed + 31) & 0xff;
      assert.equal(checkZip(bytes).valid, false);
    }
  });
});
