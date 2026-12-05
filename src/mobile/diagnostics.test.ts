import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { loginLines, parseSearches, searchLine, searchSummary } from "./diagnostics.js";

// Line shapes from run 47494056503 (artifact p3-ex-smoke-47494056503, elementx/appium-server.log); session id shortened.
const LOG = [
  '2026-12-05 07:28:50:508 [4079dcc5][HTTP] --> POST /session/abc/elements {"using":"-android uiautomator","value":"new UiSelector().resourceId(\\"home_screen-settings\\")"}',
  "2026-12-05 07:28:50:913 [4079dcc5][HTTP] <-- POST /session/abc/elements 200 405 ms - 12",
  '2026-12-05 07:28:51:000 [4079dcc5][HTTP] --> POST /session/abc/element {"using":"xpath","value":"//x"}',
  "2026-12-05 07:29:11:042 [4079dcc5][HTTP] <-- POST /session/abc/element 200 20042 ms - 12",
  "2026-12-05 07:29:11:100 [4079dcc5][HTTP] --> POST /session/abc/element/e1/click {}",
  '2026-12-05 07:29:12:000 [4079dcc5][HTTP] --> POST /session/abc/elements {"using":"xpath","value":"//y"}',
].join("\n");

void describe("parseSearches", () => {
  const searches = parseSearches(LOG);

  void it("pairs each search with its own response and leaves other commands out", () => {
    assert.deepEqual(
      searches.map((s) => [s.selector, s.ms, s.status]),
      [
        ['new UiSelector().resourceId("home_screen-settings")', 405, 200],
        ["//x", 20042, 200],
        ["//y", undefined, undefined],
      ],
    );
    assert.match(searchLine(searches[2] ?? { at: "", selector: "", ms: 1, status: 1 }), /^07:29:12:000 no answer/);
  });

  void it("summarises the range", () => {
    assert.equal(
      searchSummary(searches),
      "element searches: 3, min 405 ms, median 405 ms, max 20042 ms, over 5000 ms: 1, unanswered: 1",
    );
    assert.equal(searchSummary([]), "element searches: 0, none answered");
  });
});

void describe("loginLines", () => {
  void it("finds login posts and ignores the login-flows read", () => {
    const log = [
      '172.18.0.1 - - [04/Dec/2026:18:45:10 +0000] "GET /_matrix/client/v3/login HTTP/1.1" 200 89',
      'synapse.access.http.8008 - INFO - POST-33 - Processed request: 200 "POST /_matrix/client/v3/login HTTP/1.0"',
    ].join("\n");
    assert.equal(loginLines(log).length, 1);
    assert.deepEqual(loginLines(""), []);
  });
});
