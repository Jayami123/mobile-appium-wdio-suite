import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { base32Decode } from "./totp.js";
import { base32Encode, randomTotpSeed } from "./base32.js";

void describe("base32Encode", () => {
  void it("matches the RFC 4648 test vectors", () => {
    const vectors: Array<[string, string]> = [
      ["", ""],
      ["f", "MY"],
      ["fo", "MZXQ"],
      ["foo", "MZXW6"],
      ["foob", "MZXW6YQ"],
      ["fooba", "MZXW6YTB"],
      ["foobar", "MZXW6YTBOI"],
    ];
    for (const [plain, encoded] of vectors) {
      assert.equal(base32Encode(Buffer.from(plain, "utf8")), encoded);
    }
  });

  void it("round-trips through the decoder the TOTP helper uses", () => {
    const bytes = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255]);
    assert.deepEqual(base32Decode(base32Encode(bytes)), bytes);
  });

  void it("makes a seed of the requested size with no padding", () => {
    const seed = randomTotpSeed(20);
    assert.match(seed, /^[A-Z2-7]+$/);
    assert.equal(base32Decode(seed).length, 20);
  });
});
