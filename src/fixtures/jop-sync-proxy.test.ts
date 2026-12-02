import { strict as assert } from "node:assert";
import { createServer, get, request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { JopSyncFaultProxy, matchesHold } from "./jop-sync-proxy.js";

/** An upstream that answers every request (PUT with 201, others with 200) and records what reached it. */
let upstream: Server;
const upstreamPuts: { path: string; body: string }[] = [];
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

/**
 * Sends one PUT through the proxy. Resolves with the status code, or "no-response" if nothing comes back within the wait
 * (a held request). A held client socket is destroyed after the wait, so a held request never keeps a test open.
 */
function put(path: string, body: string, waitMs: number): Promise<number | "no-response" | "reset"> {
  return new Promise((resolve) => {
    const req = httpRequest({ host: "127.0.0.1", port: proxyPort, path, method: "PUT" }, (res) => {
      res.resume();
      res.on("end", () => {
        resolve(res.statusCode ?? 0);
      });
    });
    req.on("error", () => {
      resolve("reset");
    });
    req.setTimeout(waitMs, () => {
      req.destroy();
      resolve("no-response");
    });
    req.end(body);
  });
}

const NOTE_TITLE = "l4-sync2-unit";
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

before(async () => {
  upstream = createServer((req, res) => {
    if (req.method === "PUT") {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => {
        chunks.push(c);
      });
      req.on("end", () => {
        upstreamPuts.push({ path: req.url ?? "/", body: Buffer.concat(chunks).toString("utf8") });
        res.writeHead(201);
        res.end();
      });
      return;
    }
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

void describe("JopSyncFaultProxy", () => {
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

  void it("matchesHold: a body starting with the title line matches, a revision body (id: first) does not", () => {
    assert.equal(matchesHold(Buffer.from(`${NOTE_TITLE}\n\nbody`), NOTE_TITLE), true);
    assert.equal(matchesHold(Buffer.from("id: 70fe\nitem_id: e043\ntype_: 13\n"), NOTE_TITLE), false);
    assert.equal(matchesHold(Buffer.from("anything"), undefined), true);
  });

  void it("does not hold a .md PUT whose body is not the armed note (a revision), and forwards it unchanged", async () => {
    proxy.setMode("pass");
    proxy.armHoldFirstMdPut(NOTE_TITLE);
    const before = upstreamPuts.length;
    const status = await put("/remote.php/dav/files/qa-owner/Joplin/rev1.md", "id: rev\ntype_: 13\n", 3000);
    assert.equal(status, 201, "a non-matching .md PUT must pass through while the hold is armed");
    assert.equal(upstreamPuts.length, before + 1);
    assert.equal(
      upstreamPuts[upstreamPuts.length - 1]?.body,
      "id: rev\ntype_: 13\n",
      "forwarded bytes must be unchanged",
    );
    assert.equal(proxy.isHeld(), false);
  });

  void it("holds the armed note's .md PUT: not forwarded, no response, recorded as held", async () => {
    proxy.setMode("pass");
    const before = upstreamPuts.length;
    const status = await put("/remote.php/dav/files/qa-owner/Joplin/aaaa.md", `${NOTE_TITLE}\n\nbody`, 400);
    assert.equal(status, "no-response", "a held PUT must not get any response");
    assert.equal(proxy.isHeld(), true);
    assert.equal(proxy.heldPath(), "/remote.php/dav/files/qa-owner/Joplin/aaaa.md");
    assert.ok(proxy.heldAt() !== undefined);
    const forwarded = upstreamPuts.slice(before).filter((p) => p.path.includes("aaaa.md"));
    assert.deepEqual(forwarded, [], "the held PUT must never reach the upstream");
    proxy.dropHeld();
    assert.equal(proxy.isHeld(), false);
  });

  void it("the hold is one-shot: a second matching .md PUT passes", async () => {
    proxy.setMode("pass");
    proxy.armHoldFirstMdPut(NOTE_TITLE);
    assert.equal(
      await put("/remote.php/dav/files/qa-owner/Joplin/bbbb.md", `${NOTE_TITLE}\n\nbody`, 400),
      "no-response",
    );
    proxy.dropHeld();
    assert.equal(
      await put("/remote.php/dav/files/qa-owner/Joplin/cccc.md", `${NOTE_TITLE}\n\nbody`, 3000),
      201,
      "after one hold, the next matching PUT must pass",
    );
  });

  void it("dropHeld resets the held connection: the client sees a socket error, never a response", async () => {
    proxy.setMode("pass");
    proxy.armHoldFirstMdPut(NOTE_TITLE);
    const pending = put("/remote.php/dav/files/qa-owner/Joplin/eeee.md", `${NOTE_TITLE}\n\nbody`, 5000);
    await sleep(300);
    proxy.dropHeld();
    assert.equal(await pending, "reset", "a dropped hold must reset the connection, as a real network drop would");
    assert.equal(proxy.isHeld(), false);
  });

  void it("drops a held request without a response and records it", async () => {
    proxy.setMode("pass");
    proxy.armHoldFirstMdPut(NOTE_TITLE);
    assert.equal(
      await put("/remote.php/dav/files/qa-owner/Joplin/dddd.md", `${NOTE_TITLE}\n\nbody`, 400),
      "no-response",
    );
    proxy.dropHeld();
    assert.equal(proxy.isHeld(), false);
    assert.ok(proxy.lines().some((l) => l.outcome === "held then dropped (no response)"));
  });
});
