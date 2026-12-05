import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { collectSecrets, harnessStateDir, readSeed, secretsFromDocuments } from "./harness-seed.js";

const SEED = {
  version: 1,
  product: "synapse",
  baseUrl: "http://127.0.0.1:8008",
  users: {
    alice: { userId: "@qa-alice:p3.test", localpart: "qa-alice", password: "abcdefghijklmnopqrstuvwxyz012345" },
    bob: { userId: "@qa-bob:p3.test", password: "short" },
  },
};

const SECRETS = {
  version: 1,
  sharedSecret: "0123456789abcdef0123456789abcdef",
  users: { admin: { password: "ZYXWVUTSRQPONMLKJIHGFEDCBA987654" } },
};

void describe("harnessStateDir", () => {
  void it("points at the harness state folder for the product", () => {
    assert.equal(harnessStateDir("/repo", "opentodo").endsWith(`.harness/opentodo`), true);
  });
});

void describe("secretsFromDocuments", () => {
  void it("names nested secret leaves by their upper-cased JSON path", () => {
    const names = secretsFromDocuments("synapse", [SEED, SECRETS]).map((s) => s.name);
    assert.deepEqual(names, ["SYNAPSE_USERS_ALICE_PASSWORD", "SYNAPSE_SHAREDSECRET", "SYNAPSE_USERS_ADMIN_PASSWORD"]);
  });

  void it("skips strings shorter than the minimum length", () => {
    const names = secretsFromDocuments("synapse", [SEED]).map((s) => s.name);
    assert.equal(names.includes("SYNAPSE_USERS_BOB_PASSWORD"), false);
  });

  void it("skips values whose keys do not look like secrets", () => {
    const names = secretsFromDocuments("synapse", [SEED]).map((s) => s.name);
    assert.equal(
      names.some((n) => n.includes("BASEURL") || n.includes("USERID")),
      false,
    );
  });

  void it("returns the value only in the result, not in its name", () => {
    const [first] = secretsFromDocuments("synapse", [SEED]);
    assert.ok(first !== undefined);
    assert.equal(first.name.includes(first.value), false);
  });

  void it("returns nothing for an empty document list", () => {
    assert.deepEqual(secretsFromDocuments("synapse", []), []);
  });
});

void describe("readSeed and collectSecrets", () => {
  void it("fails closed with a message that names the next step, when the seed is missing", () => {
    assert.throws(() => readSeed("/nonexistent-p3-root", "synapse"), {
      message: "harness seed: file not found; run the harness up step first",
    });
  });

  void it("fails closed when collecting from a missing seed", () => {
    assert.throws(() => collectSecrets("/nonexistent-p3-root", "opentodo"), {
      message: "harness seed: file not found; run the harness up step first",
    });
  });
});
