import { strict as assert } from "node:assert";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { remote } from "webdriverio";
import { waitReady } from "./ready.js";

/**
 * Runs the real, pinned WebdriverIO `waitUntil`. The server only answers session creation and deletion; no device and
 * no Appium are involved.
 */
const ROOT_NODE = "Timed out after 10502ms waiting for the root AccessibilityNodeInfo in the active window.";

let server: Server;
let browser: WebdriverIO.Browser;

void describe("waitUntil and waitReady", { concurrency: false }, () => {
  before(async () => {
    server = createServer((request, response) => {
      const value = request.method === "POST" ? { sessionId: "unit", capabilities: { platformName: "Android" } } : null;
      response.writeHead(200, { "content-type": "application/json", connection: "close" });
      response.end(JSON.stringify({ value }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    browser = await remote({
      hostname: "127.0.0.1",
      port: (server.address() as AddressInfo).port,
      logLevel: "silent",
      connectionRetryCount: 0,
      capabilities: { platformName: "Android" },
    });
  });

  after(async () => {
    await browser.deleteSession();
    server.close();
  });

  void it("pinned behaviour: waitUntil keeps polling when the condition throws, and fails only at the timeout", async () => {
    let calls = 0;
    await assert.rejects(async () => {
      await browser.waitUntil(
        () => {
          calls += 1;
          throw new Error("boom");
        },
        { timeout: 400, interval: 50 },
      );
    }, /condition failed with the following reason: boom/);
    assert.ok(calls > 2, `expected several polls, got ${String(calls)}`);
  });

  void it("treats the root-node error as not ready and keeps waiting", async () => {
    let calls = 0;
    let stalls = 0;
    const value = await waitReady(
      browser,
      () => {
        calls += 1;
        if (calls < 3) return Promise.reject(new Error(ROOT_NODE));
        return Promise.resolve("ready");
      },
      { what: "screen", timeoutMs: 5000, intervalMs: 20, onNotReady: () => (stalls += 1) },
    );
    assert.equal(value, "ready");
    assert.equal(stalls, 2);
  });

  void it("rethrows any other error at once, unchanged", async () => {
    let calls = 0;
    const other = new Error("invalid selector");
    await assert.rejects(
      waitReady(
        browser,
        () => {
          calls += 1;
          return Promise.reject(other);
        },
        { what: "screen", timeoutMs: 5000, intervalMs: 20 },
      ),
      (error: unknown) => error === other,
    );
    assert.equal(calls, 1);
  });

  void it("pinned behaviour: waitUntil does not time out while the first check is still running", async () => {
    const started = Date.now();
    await assert.rejects(async () => {
      await browser.waitUntil(() => sleep(600, false), { timeout: 100, interval: 20 });
    });
    assert.ok(Date.now() - started >= 550, `waitUntil ended early, after ${String(Date.now() - started)} ms`);
  });

  void it("times out at the limit when the first check stalls, and tells the check", async () => {
    const started = Date.now();
    let late: Promise<boolean> | undefined;
    await assert.rejects(
      waitReady(
        browser,
        (wait) => {
          late = sleep(1500).then(() => wait.expired());
          return late.then(() => "too late");
        },
        { what: "chats", timeoutMs: 200, intervalMs: 50 },
      ),
      /chats: not ready within 0\.2 s/,
    );
    const took = Date.now() - started;
    assert.ok(took < 1000, `the wait ended after ${String(took)} ms`);
    assert.equal(await late, true);
  });

  void it("times out with the name of what it waited for", async () => {
    await assert.rejects(
      waitReady(browser, () => Promise.resolve(undefined), { what: "chats", timeoutMs: 200, intervalMs: 50 }),
      /chats: not ready within 0\.2 s/,
    );
  });
});
