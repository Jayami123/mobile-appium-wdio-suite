import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { OtRest, type Fetch } from "./rest.js";
import { CaseCleanup, CleanupError, isQaOwned, leakedTasks, runPrefix, sentinel, sweepTasks } from "./sentinel.js";

void describe("prefixes", () => {
  void it("builds a lower-case alphanumeric prefix and refuses an empty one", () => {
    assert.equal(runPrefix("47493519940", "P3-OT-SESS-001"), "p3ot-47493519940-sess-001");
    assert.equal(sentinel("p3ot-1-a", 2), "p3ot-1-a-2");
    assert.throws(() => runPrefix("", "P3-OT-SESS-001"), /empty/);
  });

  void it("isQaOwned is true only for our own pattern and run, and false when unsure", () => {
    assert.equal(isQaOwned("p3ot-123-sess-001-1", "123"), true);
    assert.equal(isQaOwned("p3ot-123-sess-001-1", "124"), false);
    assert.equal(isQaOwned("p3ot-123-sess-001-1"), true);
    assert.equal(isQaOwned("Buy milk"), false);
    assert.equal(isQaOwned("my p3ot-123-a task"), false);
    assert.equal(isQaOwned("p3ot-123"), false);
    assert.equal(isQaOwned(""), false);
  });
});

void describe("CaseCleanup", () => {
  void it("runs last in first out and throws a labelled error naming what failed", async () => {
    const order: string[] = [];
    const c = new CaseCleanup("P3-OT-X-001");
    c.add("first", () => {
      order.push("first");
      return Promise.resolve();
    });
    c.add("boom", () => Promise.reject(new Error("secret-ish detail")));
    c.add("third", () => {
      order.push("third");
      return Promise.resolve();
    });
    await assert.rejects(c.run(), (e: unknown) => {
      return e instanceof CleanupError && e.message === "CLEANUP FAILED: P3-OT-X-001, boom";
    });
    assert.deepEqual(order, ["third", "first"]);
  });
});

function server(tasks: { id: string; title: string }[], failPurge = false): { fetch: Fetch; deleted: string[] } {
  const deleted: string[] = [];
  const fetchImpl: Fetch = (url, init) => {
    const method = init.method ?? "GET";
    if (method === "GET") return Promise.resolve(Response.json({ tasks }));
    if (method === "DELETE" && url.endsWith("/purge")) {
      return Promise.resolve(new Response(null, { status: failPurge ? 500 : 200 }));
    }
    deleted.push(url.split("/").at(-1) ?? "");
    return Promise.resolve(new Response(null, { status: 204 }));
  };
  return { fetch: fetchImpl, deleted };
}

void describe("sweep and leak check", () => {
  const tasks = [
    { id: "1", title: "p3ot-9-a-1" },
    { id: "2", title: "p3ot-8-a-1" },
    { id: "3", title: "Real task" },
  ];

  void it("removes only QA-owned tasks of this run", async () => {
    const s = server(tasks);
    const client = new OtRest({ baseUrl: "http://x", fetch: s.fetch }).asToken("t");
    assert.equal(await sweepTasks(client, "9"), 1);
    assert.deepEqual(s.deleted, ["1"]);
  });

  void it("a purge that fails is a labelled cleanup error", async () => {
    const s = server(tasks, true);
    const client = new OtRest({ baseUrl: "http://x", fetch: s.fetch }).asToken("t");
    await assert.rejects(sweepTasks(client, "9", "P3-OT-X-001"), /CLEANUP FAILED: P3-OT-X-001/);
  });

  void it("the leak check lists only QA-owned leftovers and fails when the list cannot be read", async () => {
    const client = new OtRest({ baseUrl: "http://x", fetch: server(tasks).fetch }).asToken("t");
    assert.deepEqual(await leakedTasks(client, "9"), ["p3ot-9-a-1"]);
    const down = new OtRest({
      baseUrl: "http://x",
      fetch: () => Promise.resolve(new Response("", { status: 500 })),
    }).asToken("t");
    await assert.rejects(leakedTasks(down, "9"), /CLEANUP FAILED: leak check/);
  });
});
