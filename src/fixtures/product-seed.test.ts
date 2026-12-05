import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { emulatorUrl, parseOpenTodoSeed, parseSynapseSeed } from "./product-seed.js";

// Shapes (field names only) as read in probe run 47400560542. Values here are placeholders, not real credentials.
const synapseSeed = {
  users: { alice: { userId: "@qa-alice:p3.test" } },
  tls: { caCertPath: "/x/ca.crt", publicHttpsUrl: "https://10.0.2.2:8448" },
};
const synapseSecrets = { users: { alice: { password: "placeholder-value-1" } } };

void describe("parseSynapseSeed", () => {
  void it("reads the user, the CA path and the https url", () => {
    const s = parseSynapseSeed(synapseSeed, synapseSecrets);
    assert.equal(s.aliceUserId, "@qa-alice:p3.test");
    assert.equal(s.publicHttpsUrl, "https://10.0.2.2:8448");
  });

  void it("names the missing field and never echoes a value", () => {
    assert.throws(() => parseSynapseSeed({ ...synapseSeed, tls: undefined }, synapseSecrets), /tls/);
    assert.throws(
      () => parseSynapseSeed(synapseSeed, { users: { alice: {} } }),
      (e: Error) => /password/.test(e.message) && !e.message.includes("placeholder"),
    );
  });
});

void describe("parseOpenTodoSeed", () => {
  void it("reads the base url and the owner", () => {
    const s = parseOpenTodoSeed(
      { baseUrl: "http://127.0.0.1:8082", users: { owner: { email: "qa-owner@p3.test", name: "QA Owner" } } },
      { users: { owner: { password: "placeholder-value-2" } } },
    );
    assert.equal(s.baseUrl, "http://127.0.0.1:8082");
    assert.equal(s.ownerEmail, "qa-owner@p3.test");
    assert.equal(s.ownerName, "QA Owner");
  });

  void it("fails closed on a missing owner", () => {
    assert.throws(() => parseOpenTodoSeed({ baseUrl: "http://127.0.0.1:8082", users: {} }, {}), /owner/);
  });
});

void describe("emulatorUrl", () => {
  void it("maps the runner host to 10.0.2.2 and keeps the port", () => {
    assert.equal(emulatorUrl("http://127.0.0.1:8082"), "http://10.0.2.2:8082");
  });

  void it("refuses another host", () => {
    assert.throws(() => emulatorUrl("http://example.com:8082"), /host/);
  });
});
