import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { escapeInputText, keyForChar } from "./adb.js";

void describe("escapeInputText", () => {
  void it("passes simple identifiers and the harness URL through unchanged", () => {
    assert.equal(escapeInputText("qa-owner"), "qa-owner");
    assert.equal(
      escapeInputText("http://10.0.2.2:8080/remote.php/dav/files/qa-owner/Joplin"),
      "http://10.0.2.2:8080/remote.php/dav/files/qa-owner/Joplin",
    );
  });

  void it("allows @ . : - _ / and sends a space as %s", () => {
    assert.equal(escapeInputText("@qa-alice:p3.test"), "@qa-alice:p3.test");
    assert.equal(escapeInputText("a_b/c d"), "a_b/c%sd");
  });

  void it("refuses characters outside the safe set instead of guessing an escape", () => {
    assert.throws(() => escapeInputText("100%"), /safe set/);
    assert.throws(() => escapeInputText("quote'd"), /safe set/);
  });
});

void describe("keyForChar", () => {
  void it("maps letters, digits and dash to Android keycodes", () => {
    assert.deepEqual(keyForChar("a"), { kind: "keyevent", codes: [29] });
    assert.deepEqual(keyForChar("z"), { kind: "keyevent", codes: [54] });
    assert.deepEqual(keyForChar("0"), { kind: "keyevent", codes: [7] });
    assert.deepEqual(keyForChar("9"), { kind: "keyevent", codes: [16] });
    assert.deepEqual(keyForChar("-"), { kind: "keyevent", codes: [69] });
  });

  void it("maps underscore to a Shift + MINUS combination", () => {
    assert.deepEqual(keyForChar("_"), { kind: "keycombination", codes: [59, 69] });
  });

  void it("refuses characters outside the supported set", () => {
    assert.throws(() => {
      keyForChar("!");
    }, /supported set/);
  });
});
