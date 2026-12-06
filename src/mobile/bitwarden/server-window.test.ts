import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { findRoute, linesSince, loginIps, routeLines } from "./server-window.js";

const LOG = [
  "2026-12-06T04:00:00Z [request][INFO] GET /api/config => 200 OK",
  "2026-12-06T04:00:01Z [request][INFO] POST /identity/connect/token => 400 Bad Request",
  "2026-12-06T04:00:02Z [request][INFO] POST /identity/connect/token => 200 OK",
  "2026-12-06T04:00:02Z [vaultwarden::api::identity][INFO] User qa-vault@p3.test logged in successfully. IP: 172.18.0.1",
  "2026-12-06T04:00:03Z [request][INFO] PUT /api/ciphers/abc => 400 Bad Request",
  "not a request line",
].join("\n");

void describe("server-window", () => {
  void it("parses method, path and status and ignores other lines", () => {
    assert.equal(routeLines(LOG).length, 4);
  });
  void it("finds a route with a status", () => {
    assert.equal(findRoute(LOG, { method: "POST", path: /^\/identity\/connect\/token$/, status: 400 }).length, 1);
    assert.equal(findRoute(LOG, { method: "PUT", path: /^\/api\/ciphers\/[^/]+$/ }).length, 1);
    assert.equal(findRoute(LOG, { method: "DELETE", path: /.*/ }).length, 0);
  });
  void it("lists login IPs", () => {
    assert.deepEqual(loginIps(LOG), ["172.18.0.1"]);
  });

  void it("excludes a line exactly at the boundary and one just before it, and includes one just after it", () => {
    const at = (ts: string): string => `${ts} (login) POST /identity/connect/token => 429 Too Many Requests`;
    const log = [
      at("2026-12-06T06:32:35.499999999Z"),
      at("2026-12-06T06:32:35.500000000Z"),
      at("2026-12-06T06:32:35.501000000Z"),
      "no timestamp POST /identity/connect/token => 429",
    ].join("\n");
    const kept = routeLines(linesSince(log, "2026-12-06T06:32:35.500Z"));
    assert.equal(kept.length, 1);
    assert.match(kept[0]?.line ?? "", /35\.501000000Z/);
    assert.throws(() => linesSince(log, "not a date"), /not a timestamp/);
  });
});
