import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { isForeground } from "./process.js";

void describe("process", () => {
  void it("is foreground only on an exact package match", () => {
    assert.equal(isForeground("com.x8bit.bitwarden", "com.x8bit.bitwarden"), true);
    assert.equal(isForeground(" com.x8bit.bitwarden\n", "com.x8bit.bitwarden"), true);
    assert.equal(isForeground("com.android.systemui", "com.x8bit.bitwarden"), false);
    assert.equal(isForeground("", "com.x8bit.bitwarden"), false);
    assert.equal(isForeground(undefined, "com.x8bit.bitwarden"), false);
  });
});
