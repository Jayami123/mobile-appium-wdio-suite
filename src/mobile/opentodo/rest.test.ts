import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { errorCode, OtRest, sessionPairFrom, taskRefs, taskTitles, type Fetch } from "./rest.js";

interface Seen {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

function seenAt(seen: Seen[], index: number): Seen {
  const value = seen[index];
  assert.ok(value);
  return value;
}

function fake(reply: (seen: Seen) => Response): { fetch: Fetch; seen: Seen[] } {
  const seen: Seen[] = [];
  return {
    seen,
    fetch: (url, init) => {
      const s: Seen = {
        url,
        method: init.method ?? "GET",
        headers: (init.headers ?? {}) as Record<string, string>,
        ...(typeof init.body === "string" ? { body: init.body } : {}),
      };
      seen.push(s);
      return Promise.resolve(reply(s));
    },
  };
}

void describe("OtRest", () => {
  void it("sends the API token as Bearer and parses JSON", async () => {
    const f = fake(() => Response.json({ tasks: [{ id: "1", title: "a" }] }));
    const rest = new OtRest({ baseUrl: "http://x", fetch: f.fetch });
    const r = await rest.asToken("tok").listTasks();
    assert.equal(r.status, 200);
    assert.deepEqual(taskTitles(r.body), ["a"]);
    assert.equal(seenAt(f.seen, 0).headers["authorization"], "Bearer tok");
    assert.equal(seenAt(f.seen, 0).url, "http://x/api/v1/tasks");
  });

  void it("creates with an idempotency key header", async () => {
    const f = fake(() => Response.json({ id: "9" }, { status: 201 }));
    const rest = new OtRest({ baseUrl: "http://x", fetch: f.fetch });
    const r = await rest.asToken("t").createTask({ title: "p3ot-1-a" }, "key-1");
    assert.equal(r.status, 201);
    assert.equal(seenAt(f.seen, 0).headers["idempotency-key"], "key-1");
    assert.equal(seenAt(f.seen, 0).body, '{"title":"p3ot-1-a"}');
  });

  void it("a public read carries no credential", async () => {
    const f = fake(() => new Response("", { status: 404 }));
    const rest = new OtRest({ baseUrl: "http://x", fetch: f.fetch });
    const r = await rest.publicList("abc/def");
    assert.equal(r.status, 404);
    assert.equal(seenAt(f.seen, 0).url, "http://x/api/v1/public/abc%2Fdef");
    assert.deepEqual(seenAt(f.seen, 0).headers, {});
  });

  void it("logs in, keeps the cookie inside the session and refuses a failed login without printing anything", async () => {
    const f = fake((s) =>
      s.url.endsWith("/auth/login")
        ? new Response("{}", {
            status: 200,
            headers: { "set-cookie": "opentodo_session=abcdef123456; Path=/; HttpOnly" },
          })
        : new Response(null, { status: 204 }),
    );
    const rest = new OtRest({ baseUrl: "http://x", fetch: f.fetch });
    const session = await rest.login("a@b", "pw");
    const out = await session.signOutEverywhere();
    assert.equal(out.status, 204);
    assert.equal(seenAt(f.seen, 1).headers["cookie"], "opentodo_session=abcdef123456");
    const bad = fake(() => new Response("{}", { status: 401 }));
    await assert.rejects(
      new OtRest({ baseUrl: "http://x", fetch: bad.fetch }).login("a@b", "pw"),
      (error: unknown) => error instanceof Error && error.message === "login failed: status 401",
    );
  });

  void it("changePassword uses the new password for the next reauth", async () => {
    const f = fake((s) =>
      s.url.endsWith("/auth/login")
        ? new Response("{}", { status: 200, headers: { "set-cookie": "opentodo_session=zzzzzzzz; Path=/" } })
        : new Response(null, { status: 204 }),
    );
    const session = await new OtRest({ baseUrl: "http://x", fetch: f.fetch }).login("a@b", "old");
    await session.changePassword("new");
    await session.reauth();
    assert.equal(seenAt(f.seen, f.seen.length - 1).body, '{"password":"new"}');
  });
});

void describe("cookie writes", () => {
  void it("a bodiless cookie write sends an empty JSON object, a bearer write sends none", async () => {
    const f = fake((s) =>
      s.url.endsWith("/auth/login")
        ? new Response("{}", { status: 200, headers: { "set-cookie": "opentodo_session=zzzzzzzz; Path=/" } })
        : new Response(null, { status: 204 }),
    );
    const rest = new OtRest({ baseUrl: "http://x", fetch: f.fetch });
    const session = await rest.login("a@b", "pw");
    await session.signOutEverywhere();
    const cookieWrite = seenAt(f.seen, 1);
    assert.equal(cookieWrite.body, "{}");
    assert.equal(cookieWrite.headers["content-type"], "application/json");
    await rest.asToken("t").deleteTask("1");
    assert.equal(seenAt(f.seen, 2).body, undefined);
  });

  void it("errorCode reads a string error, a nested code or none", () => {
    assert.equal(errorCode({ error: "bad_origin" }), "bad_origin");
    assert.equal(errorCode({ error: { code: "reauth_required" } }), "reauth_required");
    assert.equal(errorCode({ code: "link_invalid" }), "link_invalid");
    assert.equal(errorCode(undefined), "none");
  });
});

void describe("parsers", () => {
  void it("sessionPairFrom picks only a non-empty opentodo_session pair", () => {
    assert.equal(sessionPairFrom(["other=1; Path=/", "opentodo_session=abc; Path=/"]), "opentodo_session=abc");
    assert.equal(sessionPairFrom(["opentodo_session=; Max-Age=0"]), undefined);
    assert.equal(sessionPairFrom([]), undefined);
  });

  void it("taskTitles and taskRefs give nothing for a body that is not the documented shape", () => {
    assert.deepEqual(taskTitles(undefined), []);
    assert.deepEqual(taskTitles({ tasks: "no" }), []);
    assert.deepEqual(taskTitles({ tasks: [{ title: 3 }, { title: "ok" }] }), ["ok"]);
    assert.deepEqual(
      taskRefs({
        tasks: [
          { id: "1", title: "t" },
          { id: 2, title: "u" },
        ],
      }),
      [{ id: "1", title: "t" }],
    );
  });
});
