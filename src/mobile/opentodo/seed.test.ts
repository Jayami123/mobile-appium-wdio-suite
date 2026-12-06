import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { parseOtSeed, smokeSeedFor } from "./seed.js";

const user = (n: string) => ({
  email: `${n}@p3.test`,
  name: `Name ${n}`,
  role: "member",
  userId: `id-${n}`,
  password: `pw-${n}-xxxxxxxx`,
  apiToken: `tok-${n}-xxxxxxxx`,
});
const seed = {
  version: 1,
  product: "opentodo",
  baseUrl: "http://127.0.0.1:8082",
  publicUrl: "http://10.0.2.2:18082",
  users: { owner: user("o"), memberA: user("a"), memberB: user("b") },
};

void describe("parseOtSeed", () => {
  void it("reads the three users and both addresses", () => {
    const parsed = parseOtSeed(seed);
    assert.equal(parsed.baseUrl, "http://127.0.0.1:8082");
    assert.equal(parsed.publicUrl, "http://10.0.2.2:18082");
    assert.equal(parsed.users.memberB.email, "b@p3.test");
  });

  void it("takes a missing password from secrets.json", () => {
    const noPw = { ...seed, users: { ...seed.users, owner: { ...user("o"), password: "" } } };
    const parsed = parseOtSeed(noPw, { users: { owner: { password: "from-secrets-1" } } });
    assert.equal(parsed.users.owner.password, "from-secrets-1");
  });

  void it("names the field and never a value when something is missing", () => {
    const broken = { ...seed, users: { ...seed.users, memberA: { ...user("a"), apiToken: "" } } };
    assert.throws(
      () => parseOtSeed(broken),
      (error: unknown) => {
        const text = error instanceof Error ? error.message : "";
        return text.includes("users.memberA.apiToken") && !text.includes("pw-a");
      },
    );
    assert.throws(() => parseOtSeed({ ...seed, users: { owner: user("o") } }), /users\.memberA/);
  });
});

void describe("smokeSeedFor", () => {
  void it("fills the smoke seed with one user and the given address", () => {
    const smoke = smokeSeedFor(parseOtSeed(seed), "memberB", "http://127.0.0.1:18082");
    assert.equal(smoke.baseUrl, "http://127.0.0.1:18082");
    assert.equal(smoke.ownerEmail, "b@p3.test");
    assert.equal(smoke.ownerName, "Name b");
  });
});
