import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { clipVerdict, parseClipLog } from "./clip.js";

// Excerpt from the probe run 47673265017 (02-install-launch.txt), plus the other two forms the fixture can log.
const LOG = `12-06 16:33:53.007  2082  2082 I P3FIX   : clip sensitive=true
`;

void describe("parseClipLog", () => {
  void it("parses the sensitive form from a real logcat line", () => {
    assert.deepEqual(parseClipLog(LOG), [{ form: "sensitive", value: true }]);
  });
  void it("parses the null forms and the length", () => {
    const text = [
      "12-06 16:34:00.001  1 1 I P3FIX   : clip read=null",
      "12-06 16:34:01.001  1 1 I P3FIX   : clip length=11",
      "12-06 16:34:01.002  1 1 I P3FIX   : clip extras=null",
      "12-06 16:34:02.001  1 1 I P3FIX   : clip sensitive=false",
    ].join("\n");
    assert.deepEqual(parseClipLog(text), [
      { form: "read-null" },
      { form: "length", length: 11 },
      { form: "extras-null" },
      { form: "sensitive", value: false },
    ]);
  });
  void it("skips other lines and unexpected values", () => {
    const text = "I OtherTag: clip sensitive=true\nI P3FIX   : clip sensitive=maybe\nI P3FIX   : sentinel write failed";
    assert.deepEqual(parseClipLog(text), []);
  });
});

void describe("clipVerdict", () => {
  void it("uses the last flag-bearing line", () => {
    assert.deepEqual(
      clipVerdict([
        { form: "sensitive", value: false },
        { form: "length", length: 3 },
        { form: "sensitive", value: true },
      ]),
      { kind: "sensitive", value: true },
    );
  });
  void it("separates no clip, no extras and no line", () => {
    assert.deepEqual(clipVerdict([{ form: "read-null" }]), { kind: "no-clip" });
    assert.deepEqual(clipVerdict([{ form: "length", length: 1 }, { form: "extras-null" }]), { kind: "no-extras" });
    assert.deepEqual(clipVerdict([]), { kind: "no-line" });
  });
});
