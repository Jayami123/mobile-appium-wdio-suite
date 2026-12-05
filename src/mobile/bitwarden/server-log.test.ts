import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { checkTokenGrant, tokenGrantLines, type LogSource } from "./server-log.js";

const GRANT =
  "2026-12-05T21:05:45.642Z [2026-12-05 21:05:45.642][response][INFO] (login) POST /identity/connect/token => 200 OK";
const REQUEST = "2026-12-05T21:05:45.515Z [2026-12-05 21:05:45.515][request][INFO] POST /identity/connect/token";
const REFUSED = "2026-12-05T21:05:45.642Z [..][response][INFO] (login) POST /identity/connect/token => 400 Bad Request";

const source = (logs: string[], name: string | undefined = "qa-harness-vaultwarden-vaultwarden-1"): LogSource => {
  let at = 0;
  return {
    containerName: () => Promise.resolve(name),
    logsSince: () => Promise.resolve(logs[Math.min(at++, logs.length - 1)] ?? ""),
  };
};

void describe("tokenGrantLines", () => {
  void it("keeps the 200 response line only", () => {
    assert.deepEqual(tokenGrantLines([REQUEST, GRANT, REFUSED].join("\n")), [GRANT]);
    assert.deepEqual(tokenGrantLines("GET /api/sync => 200 OK"), []);
  });
});

void describe("checkTokenGrant", () => {
  void it("passes when the grant is in the window", async () => {
    const result = await checkTokenGrant("2026-12-05T21:05:00Z", source([`${REQUEST}\n${GRANT}`]), 1000, 10);
    assert.equal(result.ok, true);
    assert.deepEqual(result.grants, [GRANT]);
  });

  void it("waits for a late line", async () => {
    const result = await checkTokenGrant("2026-12-05T21:05:00Z", source([REQUEST, REQUEST, GRANT]), 1000, 10);
    assert.equal(result.ok, true);
  });

  void it("fails with a labelled error when the grant is missing, a 400 does not count", async () => {
    const result = await checkTokenGrant("2026-12-05T21:05:00Z", source([`${REQUEST}\n${REFUSED}`]), 50, 10);
    assert.equal(result.ok, false);
    assert.match(result.error ?? "", /^SERVER-SIDE: no "POST \/identity\/connect\/token => 200"/);
    assert.ok(result.window.includes(REFUSED));
  });

  void it("fails with a labelled error when there is no container or docker fails", async () => {
    assert.match(
      (await checkTokenGrant("x", { ...source([""]), containerName: () => Promise.resolve(undefined) }, 50, 10))
        .error ?? "",
      /^SERVER-SIDE: no harness/,
    );
    const broken: LogSource = {
      containerName: () => Promise.resolve("c"),
      logsSince: () => Promise.reject(new Error("boom")),
    };
    assert.match((await checkTokenGrant("x", broken, 50, 10)).error ?? "", /^SERVER-SIDE: docker logs failed/);
  });
});
