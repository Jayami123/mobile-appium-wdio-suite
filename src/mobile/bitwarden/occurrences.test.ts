import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { countOccurrences, countSecrets } from "./occurrences.js";

void describe("countOccurrences and countSecrets", () => {
  void it("counts non-overlapping occurrences", () => {
    assert.equal(countOccurrences(Buffer.from("aXbXXc"), "X"), 3);
    assert.equal(countOccurrences(Buffer.from("aaaa"), "aa"), 2);
    assert.equal(countOccurrences(Buffer.from("none"), "X"), 0);
    assert.equal(countOccurrences(Buffer.from("none"), ""), 0);
  });

  void it("lists only the files that hold the secret, by name and count, never the value", () => {
    const secrets = [{ name: "VAULTWARDEN_ACCOUNT_MASTERPASSWORD", value: "placeholder-value-1" }];
    const files = [
      { file: "a.log", bytes: Buffer.from("x placeholder-value-1 y placeholder-value-1") },
      { file: "b.log", bytes: Buffer.from("clean") },
    ];
    const counts = countSecrets(files, secrets);
    assert.deepEqual(counts, [{ file: "a.log", name: "VAULTWARDEN_ACCOUNT_MASTERPASSWORD", count: 2 }]);
    assert.equal(JSON.stringify(counts).includes("placeholder"), false);
  });
});
