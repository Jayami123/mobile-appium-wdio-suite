import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { redact, redactTokens } from "./redact.js";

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

void describe("redactTokens", () => {
  void it("replaces token shapes and counts them", () => {
    const input =
      "a syt_placeholder_placeholder b Authorization: Bearer placeholderplaceholder c ?access_token=placeholder1&x=1";
    const result = redactTokens(input);
    assert.equal(
      result.text,
      "a <REDACTED:ACCESS_TOKEN> b Authorization: Bearer <REDACTED:BEARER> c ?access_token=<REDACTED:TOKEN>&x=1",
    );
    assert.equal(result.count, 3);
  });

  void it("replaces an opentodo_session cookie value and leaves a cleared one", () => {
    const result = redactTokens("Cookie: opentodo_session=AbCdEf0123456789xyz; theme=dark");
    assert.equal(result.text, "Cookie: opentodo_session=<REDACTED:SESSION>; theme=dark");
    assert.equal(result.count, 1);
    assert.deepEqual(redactTokens("Set-Cookie: opentodo_session=; Max-Age=0"), {
      text: "Set-Cookie: opentodo_session=; Max-Age=0",
      count: 0,
    });
  });

  void it("leaves ordinary log lines alone", () => {
    const line = '"POST /_matrix/client/v3/login HTTP/1.1" 200 89 access_token=<redacted>';
    assert.deepEqual(redactTokens(line), { text: line, count: 0 });
  });
});
