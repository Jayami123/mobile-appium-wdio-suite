import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { redact } from "./redact.js";

const secrets = [
  { name: "A_PASSWORD", value: "placeholder-aaaa" },
  { name: "B_PASSWORD", value: "placeholder-bbbb" },
];

void describe("redact", () => {
  void it("replaces every occurrence and names the variable only", () => {
    const result = redact(Buffer.from("x placeholder-aaaa y placeholder-aaaa z"), secrets);
    assert.equal(result.bytes.toString("utf8"), "x <REDACTED:A_PASSWORD> y <REDACTED:A_PASSWORD> z");
    assert.deepEqual(result.names, ["A_PASSWORD"]);
  });

  void it("leaves clean bytes untouched", () => {
    const result = redact(Buffer.from("nothing here"), secrets);
    assert.equal(result.bytes.toString("utf8"), "nothing here");
    assert.deepEqual(result.names, []);
  });
});
