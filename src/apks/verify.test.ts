import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { type ApkPin, parsePins, sha256Hex, verifyAgainstPin } from "./verify.js";

const BYTES = new TextEncoder().encode("not-a-real-apk-just-test-bytes");
const DIGEST = sha256Hex(BYTES);

const PIN: ApkPin = {
  product: "Test",
  version: "0.0.0",
  sourceRepo: "https://example.invalid/repo",
  tag: "v0",
  assetName: "test.apk",
  downloadUrl: "https://example.invalid/test.apk",
  size: BYTES.length,
  sha256: DIGEST,
  githubDigest: `sha256:${DIGEST}`,
  packageName: null,
  launchActivity: null,
};

void describe("sha256Hex", () => {
  void it("matches the known SHA-256 of the empty input", () => {
    assert.equal(sha256Hex(new Uint8Array()), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });
});

void describe("verifyAgainstPin", () => {
  void it("accepts a hash match with the expected size and matching github digest", () => {
    assert.deepEqual(verifyAgainstPin(PIN, BYTES.length, DIGEST), { ok: true });
  });

  void it("rejects a sha256 mismatch at the expected size", () => {
    const other = sha256Hex(new TextEncoder().encode("different"));
    assert.deepEqual(verifyAgainstPin(PIN, BYTES.length, other), { ok: false, reason: "sha256-mismatch" });
  });

  void it("rejects a truncated file (size mismatch) before comparing hashes", () => {
    assert.deepEqual(verifyAgainstPin(PIN, BYTES.length - 1, DIGEST), { ok: false, reason: "size-mismatch" });
  });

  void it("rejects when the github digest disagrees with the pinned sha256", () => {
    const bad = { ...PIN, githubDigest: `sha256:${"0".repeat(64)}` };
    assert.deepEqual(verifyAgainstPin(bad, BYTES.length, DIGEST), { ok: false, reason: "github-digest-mismatch" });
  });
});

void describe("parsePins", () => {
  const valid = JSON.stringify({ apps: { test: PIN } });

  void it("parses a well-formed pins file", () => {
    assert.equal(parsePins(valid).apps["test"]?.sha256, DIGEST);
  });

  void it("rejects malformed JSON", () => {
    assert.throws(() => parsePins("{"), /not valid JSON/);
  });

  void it("rejects a missing apps object", () => {
    assert.throws(() => parsePins("{}"), /missing apps/);
  });

  void it("rejects a sha256 that is not 64 lowercase hex characters", () => {
    const bad = JSON.stringify({ apps: { test: { ...PIN, sha256: "ABC" } } });
    assert.throws(() => parsePins(bad), /sha256 must be 64/);
  });

  void it("rejects a non-integer size", () => {
    const bad = JSON.stringify({ apps: { test: { ...PIN, size: 1.5 } } });
    assert.throws(() => parsePins(bad), /size must be a positive integer/);
  });
});
