import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { escapeInputText } from "./adb.js";

void describe("escapeInputText", () => {
  void it("passes simple identifiers and the harness URL through unchanged", () => {
    assert.equal(escapeInputText("qa-owner"), "qa-owner");
    assert.equal(
      escapeInputText("http://10.0.2.2:8080/remote.php/dav/files/qa-owner/Joplin"),
      "http://10.0.2.2:8080/remote.php/dav/files/qa-owner/Joplin",
    );
  });

  void it("refuses characters outside the safe set instead of guessing an escape", () => {
    assert.throws(() => escapeInputText("has space"), /safe set/);
    assert.throws(() => escapeInputText("quote'd"), /safe set/);
  });
});
