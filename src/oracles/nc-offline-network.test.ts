import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AIRPLANE_CUT,
  cutIsProven,
  isAirplaneOn,
  parseRawGet,
  rawGetRequest,
  rawGetShellCommand,
} from "./nc-offline-network.js";

// The raw GET outputs below are the exact strings printed by the probe runs (rounds 1 to 8). They are fixtures.
const ANSWER_200 = "HTTP/1.1 200 OK\nDate: Sat, 28 Nov 2026 22:12:23 GMT\nServer: Apache/2.4.69 (Debian)\nrc=0";
const CUT_UNREACHABLE = "rc=1\nnc: connect: Network is unreachable";
const ROUTE_CUT = "RTNETLINK answers: Network is unreachable";

void describe("nc-offline-network: airplane cut commands", () => {
  void it("uses the commands proven by the probe runs", () => {
    assert.equal(AIRPLANE_CUT.enable, "cmd connectivity airplane-mode enable");
    assert.equal(AIRPLANE_CUT.disable, "cmd connectivity airplane-mode disable");
    assert.equal(AIRPLANE_CUT.state, "settings get global airplane_mode_on");
  });

  void it("refuses svc wifi and svc data: they are not cut primitives for 10.0.2.2", () => {
    const all = Object.values(AIRPLANE_CUT).join(" ");
    assert.equal(/svc (wifi|data)/.test(all), false);
  });
});

void describe("nc-offline-network: raw GET request", () => {
  void it("builds an HTTP/1.0 request with the Host header and closes the connection", () => {
    assert.equal(
      rawGetRequest("10.0.2.2:8080", "/status.php"),
      "GET /status.php HTTP/1.0\r\nHost: 10.0.2.2:8080\r\nConnection: close\r\n\r\n",
    );
  });

  void it("refuses an empty Host header and a path without a leading slash", () => {
    assert.throws(() => rawGetRequest(" ", "/status.php"), /Host header/);
    assert.throws(() => rawGetRequest("10.0.2.2:8080", "status.php"), /start with \//);
  });

  void it("builds the toybox nc command that prints the exit code", () => {
    assert.equal(
      rawGetShellCommand(),
      "toybox nc -w 5 10.0.2.2 8080 < /data/local/tmp/lane1-status-req.txt; echo rc=$?",
    );
  });

  void it("refuses an invalid port", () => {
    assert.throws(() => rawGetShellCommand("10.0.2.2", 0), /invalid port/);
    assert.throws(() => rawGetShellCommand("10.0.2.2", 70000), /invalid port/);
  });
});

void describe("nc-offline-network: parsing the raw GET", () => {
  void it("reads a 200 answer as ok with its status line", () => {
    assert.deepEqual(parseRawGet(ANSWER_200), { ok: true, statusLine: "HTTP/1.1 200 OK" });
  });

  void it("reads the unreachable output as not ok, with no status line", () => {
    assert.deepEqual(parseRawGet(CUT_UNREACHABLE), { ok: false, statusLine: "" });
  });

  void it("reads a route error with no HTTP line as not ok", () => {
    assert.deepEqual(parseRawGet(ROUTE_CUT), { ok: false, statusLine: "" });
  });

  void it("does not treat a 503 or 500 answer as ok", () => {
    assert.equal(parseRawGet("HTTP/1.1 503 Service Unavailable\nrc=0").ok, false);
    assert.equal(parseRawGet("HTTP/1.1 500 Internal Server Error\nrc=0").ok, false);
  });
});

void describe("nc-offline-network: airplane state and the proof", () => {
  void it("reads the settings value", () => {
    assert.equal(isAirplaneOn("1\n"), true);
    assert.equal(isAirplaneOn("0"), false);
  });

  void it("refuses any other settings value", () => {
    assert.throws(() => isAirplaneOn("null"), /unexpected airplane_mode_on value/);
    assert.throws(() => isAirplaneOn(""), /unexpected airplane_mode_on value/);
  });

  void it("proves the cut only for 200, then unreachable, then 200", () => {
    const ok = parseRawGet(ANSWER_200);
    const cut = parseRawGet(CUT_UNREACHABLE);
    assert.equal(cutIsProven(ok, cut, ok), true);
  });

  void it("does not prove the cut when the GET still answers during the cut (svc wifi shape)", () => {
    const ok = parseRawGet(ANSWER_200);
    assert.equal(cutIsProven(ok, ok, ok), false);
  });

  void it("does not prove the cut when the restore does not answer", () => {
    const ok = parseRawGet(ANSWER_200);
    const cut = parseRawGet(CUT_UNREACHABLE);
    assert.equal(cutIsProven(ok, cut, cut), false);
  });

  void it("does not prove the cut when the baseline was already down", () => {
    const ok = parseRawGet(ANSWER_200);
    const cut = parseRawGet(CUT_UNREACHABLE);
    assert.equal(cutIsProven(cut, cut, ok), false);
  });
});
