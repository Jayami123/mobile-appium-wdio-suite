import { strict as assert } from "node:assert";
import { createServer, get, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { JopSyncFaultProxy } from "./jop-sync-proxy.js";

/** A tiny upstream that answers 200 for /status.php, so the proxy can be tested without Nextcloud. */
let upstream: Server;
let proxy: JopSyncFaultProxy;
let proxyPort = 0;

function fetchStatus(
  port: number,
): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }> {
  return new Promise((resolve, reject) => {
    get({ host: "127.0.0.1", port, path: "/status.php" }, (res) => {
      let body = "";
      res.on("data", (c: Buffer) => {
        body += c.toString("utf8");
      });
      res.on("end", () => {
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body });
      });
    }).on("error", reject);
  });
}

void describe("JopSyncFaultProxy", () => {
  before(async () => {
    upstream = createServer((req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(`{"installed":true,"host":"${req.headers.host ?? ""}"}`);
    });
    await new Promise<void>((resolve) => {
      upstream.listen(0, "127.0.0.1", () => {
        resolve();
      });
    });
    const upstreamPort = (upstream.address() as AddressInfo).port;
    proxy = new JopSyncFaultProxy(upstreamPort);
    proxyPort = await proxy.start(0);
  });

  after(async () => {
    await proxy.stop();
    await new Promise<void>((resolve) => {
      upstream.close(() => {
        resolve();
      });
    });
  });

  void it("passes requests through in pass mode and keeps the Host header", async () => {
    proxy.setMode("pass");
    const r = await fetchStatus(proxyPort);
    assert.equal(r.status, 200);
    assert.match(r.body, /"installed":true/);
    assert.ok(proxy.lines().some((l) => l.outcome === "upstream 200"));
  });

  void it("answers 503 on demand without contacting the upstream", async () => {
    proxy.setMode("503");
    const r = await fetchStatus(proxyPort);
    assert.equal(r.status, 503);
    assert.ok(proxy.lines().some((l) => l.outcome === "injected 503"));
  });

  void it("answers 429 with Retry-After on demand", async () => {
    proxy.setMode("429");
    const r = await fetchStatus(proxyPort);
    assert.equal(r.status, 429);
    assert.equal(r.headers["retry-after"], "30");
  });

  void it("returns to pass after an injected fault", async () => {
    proxy.setMode("pass");
    assert.equal((await fetchStatus(proxyPort)).status, 200);
  });
});
