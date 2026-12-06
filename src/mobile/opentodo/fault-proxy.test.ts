import { strict as assert } from "node:assert";
import { createServer, type Server } from "node:http";
import { after, before, describe, it } from "node:test";
import { FaultProxy, maskPath } from "./fault-proxy.js";

let upstream: Server;
let upstreamPort = 0;
let hits = 0;
let proxy: FaultProxy;
let base = "";

before(async () => {
  upstream = createServer((req, res) => {
    hits += 1;
    if (req.url === "/api/v1/json") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"authenticated":true,"version":"1"}');
      return;
    }
    res.writeHead(200, { "content-type": "text/plain", "x-seen-origin": req.headers["origin"] ?? "none" });
    res.end("ok");
  });
  await new Promise<void>((resolve) =>
    upstream.listen(0, "127.0.0.1", () => {
      resolve();
    }),
  );
  upstreamPort = (upstream.address() as { port: number }).port;
  proxy = new FaultProxy({ target: new URL(`http://127.0.0.1:${String(upstreamPort)}`), holdLimitMs: 300 });
  base = `http://127.0.0.1:${String(await proxy.start())}`;
});

after(async () => {
  await proxy.stop();
  await new Promise<void>((resolve) =>
    upstream.close(() => {
      resolve();
    }),
  );
});

void describe("FaultProxy", () => {
  void it("passes a request through untouched and logs method, path, status and no query", async () => {
    proxy.setMode("pass");
    const r = await fetch(`${base}/api/v1/auth/status?secret=1`, { headers: { origin: "http://10.0.2.2:18082" } });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("x-seen-origin"), "http://10.0.2.2:18082");
    const e = proxy.entries.at(-1);
    assert.ok(e);
    assert.equal(e.path, "/api/v1/auth/status");
    assert.equal(e.hasQuery, true);
    assert.equal(e.status, 200);
    assert.equal(e.action, "pass");
    assert.equal(JSON.stringify(e).includes("secret"), false);
  });

  void it("block cuts the connection and never reaches the server", async () => {
    proxy.setMode("block");
    const before = hits;
    await assert.rejects(fetch(`${base}/api/v1/tasks`));
    assert.equal(hits, before);
    assert.equal(proxy.entries.at(-1)?.action, "block");
    assert.equal(proxy.entries.at(-1)?.status, "reset");
    proxy.setMode("pass");
  });

  void it("hold keeps the request, then releaseHeld forwards it once", async () => {
    proxy.setMode("hold");
    const before = hits;
    const pending = fetch(`${base}/api/v1/sync`, { method: "POST", body: "{}" });
    for (let i = 0; i < 50 && proxy.heldCount() === 0; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(proxy.heldCount(), 1);
    assert.equal(hits, before);
    assert.equal(proxy.releaseHeld(), 1);
    const r = await pending;
    assert.equal(r.status, 200);
    assert.equal(hits, before + 1);
    proxy.setMode("pass");
  });

  void it("hold then reset cuts the socket and the server never sees the request", async () => {
    proxy.setMode("hold");
    const before = hits;
    const pending = fetch(`${base}/api/v1/sync`, { method: "POST", body: "{}" });
    const outcome = assert.rejects(pending);
    for (let i = 0; i < 50 && proxy.heldCount() === 0; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(proxy.resetHeld(), 1);
    await outcome;
    assert.equal(hits, before);
    assert.equal(proxy.entries.at(-1)?.status, "reset");
    proxy.setMode("pass");
  });

  void it("an unreleased hold is reset at the hold limit", async () => {
    proxy.setMode("hold");
    await assert.rejects(fetch(`${base}/api/v1/sync`, { method: "POST", body: "{}" }));
    assert.equal(proxy.heldCount(), 0);
    proxy.setMode("pass");
  });

  void it("forges the answer for one route and passes the others", async () => {
    proxy.forge({ method: "GET", path: "/api/v1/auth/status", status: 200, body: '{"revoked":true}' });
    const before = hits;
    const forged = await fetch(`${base}/api/v1/auth/status`);
    assert.equal(await forged.text(), '{"revoked":true}');
    assert.equal(hits, before);
    assert.equal(proxy.entries.at(-1)?.action, "forge");
    const other = await fetch(`${base}/api/v1/tasks`);
    assert.equal(await other.text(), "ok");
    proxy.forge(undefined);
  });

  void it("patch keeps the real answer and sets only the given fields", async () => {
    proxy.patch({ method: "GET", path: "/api/v1/json", set: { revoked: "x" } });
    const patched = await fetch(`${base}/api/v1/json`, { headers: { "accept-encoding": "gzip" } });
    assert.deepEqual(await patched.json(), { authenticated: true, version: "1", revoked: "x" });
    assert.equal(proxy.entries.at(-1)?.action, "forge");
    proxy.patch(undefined);
    const plain = await fetch(`${base}/api/v1/json`);
    assert.deepEqual(await plain.json(), { authenticated: true, version: "1" });
  });

  void it("count reports requests by path prefix from an index", async () => {
    const from = proxy.entries.length;
    await fetch(`${base}/api/v1/auth/status`);
    await fetch(`${base}/api/v1/tasks`);
    assert.equal(proxy.count("/api/v1/auth/status", from), 1);
    assert.equal(proxy.count("/api/v1/", from), 2);
  });
});

void describe("maskPath", () => {
  void it("masks token-like segments only", () => {
    assert.equal(maskPath("/api/v1/public/AbCdEfGhIjKlMnOpQrStUv"), "/api/v1/public/:tok");
    assert.equal(maskPath("/api/v1/projects/p1/members"), "/api/v1/projects/p1/members");
  });
});
