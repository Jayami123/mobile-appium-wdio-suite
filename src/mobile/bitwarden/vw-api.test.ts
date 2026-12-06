import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { loadHarnessCrypto } from "./vw-crypto.js";
import { VwClient, type Transport } from "./vw-api.js";

const EMAIL = "p3bw-1-b@p3.test";
const PASSWORD = "unit-test-master-password";

/** A fake server that holds one user and answers the routes the client uses. */
async function fakeServer(ciphers: Record<string, unknown>[] = []): Promise<{ send: Transport; calls: string[] }> {
  const crypto = await loadHarnessCrypto();
  const masterKey = crypto.deriveMasterKey(PASSWORD, EMAIL);
  const userKey = Buffer.alloc(64, 7);
  const wrapped = crypto.encryptEncString(userKey, crypto.stretchMasterKey(masterKey));
  const calls: string[] = [];
  // eslint-disable-next-line @typescript-eslint/require-await -- a fake server answers synchronously
  const send: Transport = async (method, path, _headers, body) => {
    calls.push(`${method} ${path}`);
    if (path === "/identity/connect/token") return { status: 200, text: JSON.stringify({ access_token: "tok" }) };
    if (path === "/api/accounts/profile") return { status: 200, text: JSON.stringify({ id: "uid-1", key: wrapped }) };
    if (path === "/api/ciphers" && method === "GET") return { status: 200, text: JSON.stringify({ data: ciphers }) };
    if (path === "/api/ciphers" && method === "POST") {
      assert.ok(body !== undefined && !body.includes("sentinel-plain"), "the plain name must not be sent");
      return { status: 200, text: JSON.stringify({ id: "c-new" }) };
    }
    return { status: 404, text: "" };
  };
  return { send, calls };
}

void describe("VwClient", () => {
  void it("logs in, derives the user key and lists decrypted names, with and without a cipher key", async () => {
    const crypto = await loadHarnessCrypto();
    const userKey = Buffer.alloc(64, 7);
    const cipherKey = Buffer.alloc(64, 9);
    const plain = {
      id: "c1",
      revisionDate: "2026-12-06T00:00:00Z",
      name: crypto.encryptEncString(Buffer.from("alpha"), userKey),
    };
    const keyed = {
      id: "c2",
      revisionDate: "2026-12-06T00:00:01Z",
      key: crypto.encryptEncString(cipherKey, userKey),
      name: crypto.encryptEncString(Buffer.from("beta"), cipherKey),
    };
    const { send } = await fakeServer([plain, keyed]);
    const client = new VwClient(send);
    const session = await client.login(EMAIL, PASSWORD);
    const list = await client.listCiphers(session);
    assert.deepEqual(
      list.map((c) => [c.id, c.name, c.hasCipherKey]),
      [
        ["c1", "alpha", false],
        ["c2", "beta", true],
      ],
    );
  });

  void it("fails closed with a labelled error when a name cannot be decrypted", async () => {
    const crypto = await loadHarnessCrypto();
    const bad = {
      id: "c1",
      revisionDate: "x",
      name: crypto.encryptEncString(Buffer.from("secret-name"), Buffer.alloc(64, 1)),
    };
    const { send } = await fakeServer([bad]);
    const client = new VwClient(send);
    const session = await client.login(EMAIL, PASSWORD);
    await assert.rejects(
      client.listCiphers(session),
      (e: Error) => /^ORACLE: cannot decrypt/.test(e.message) && !e.message.includes("secret-name"),
    );
  });

  void it("creates a login cipher without sending the plain name", async () => {
    const { send, calls } = await fakeServer();
    const client = new VwClient(send);
    const session = await client.login(EMAIL, PASSWORD);
    assert.equal(await client.createLogin(session, "sentinel-plain", "u", "p"), "c-new");
    assert.ok(calls.includes("POST /api/ciphers"));
  });

  void it("reports a refused login as a status, and login() throws without the body", async () => {
    const send: Transport = () => Promise.resolve({ status: 429, text: "Too many attempts for password-secret" });
    const client = new VwClient(send);
    assert.equal((await client.tryLogin(EMAIL, PASSWORD)).status, 429);
    await assert.rejects(client.login(EMAIL, PASSWORD), (e: Error) => e.message === "vaultwarden login: status 429");
  });

  void it("a cleanup failure is labelled", async () => {
    const send: Transport = () => Promise.resolve({ status: 400, text: "" });
    const client = new VwClient(send);
    await assert.rejects(
      client.deleteCipher({ accessToken: "t" } as never, "id"),
      /^Error: CLEANUP FAILED: delete cipher, status 400$/,
    );
  });
});

void describe("VwClient writes", () => {
  void it("updates a login without sending the plain name and reports only the status", async () => {
    const seen: string[] = [];
    const send: Transport = (method, path, _h, body) => {
      seen.push(`${method} ${path}`);
      if (path === "/identity/connect/token")
        return Promise.resolve({ status: 200, text: JSON.stringify({ access_token: "t" }) });
      if (path === "/api/accounts/profile") {
        return loadHarnessCrypto().then((crypto) => ({
          status: 200,
          text: JSON.stringify({
            id: "u1",
            key: crypto.encryptEncString(
              Buffer.alloc(64, 7),
              crypto.stretchMasterKey(crypto.deriveMasterKey(PASSWORD, EMAIL)),
            ),
          }),
        }));
      }
      assert.ok(body !== undefined && !body.includes("plain-new-name"));
      return Promise.resolve({ status: 400, text: "The client copy of this cipher is out of date" });
    };
    const client = new VwClient(send);
    const session = await client.login(EMAIL, PASSWORD);
    assert.equal(await client.updateLogin(session, "c1", "plain-new-name", "u", "p"), 400);
    assert.ok(seen.includes("PUT /api/ciphers/c1"));
  });
});
