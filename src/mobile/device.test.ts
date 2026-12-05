import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { caListingOk } from "./device.js";

void describe("caListingOk", () => {
  void it("accepts owner system, mode 644", () => {
    const ok = "-rw-r--r-- 1 system system u:object_r:user_profile_data_file:s0 1342 2026-12-04 18:40 7d6fca86.0";
    assert.equal(caListingOk(ok, "7d6fca86"), true);
  });

  void it("rejects another owner, another mode or another hash", () => {
    const wrongOwner = "-rw------- 1 root root u:object_r:x:s0 1 2026-12-04 18:40 7d6fca86.0";
    const wrongHash = "-rw-r--r-- 1 system system u:object_r:x:s0 1 2026-12-04 18:40 aaaaaaaa.0";
    assert.equal(caListingOk(wrongOwner, "7d6fca86"), false);
    assert.equal(caListingOk(wrongHash, "7d6fca86"), false);
  });
});
