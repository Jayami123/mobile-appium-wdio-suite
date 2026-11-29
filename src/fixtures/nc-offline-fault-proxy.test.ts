import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  afterInjection,
  isChunkPut,
  matchesPolicy,
  PASS_THROUGH,
  parsePolicy,
  shouldInject,
  type FaultPolicy,
} from "./nc-offline-fault-proxy.js";

const CHUNK = "/remote.php/dav/uploads/qa-owner/web-file-upload-abc123/00001";
const FILE = "/remote.php/dav/files/qa-owner/lane1-chunk-abc.bin";

const faulted = (match: FaultPolicy["match"], remaining = 1): FaultPolicy => ({
  mode: "fault",
  status: 503,
  match,
  remaining,
});

void describe("nc-offline-fault-proxy: which requests are chunk PUTs", () => {
  void it("recognises a chunk PUT under the uploads area", () => {
    assert.equal(isChunkPut("PUT", CHUNK), true);
  });

  void it("does not treat a normal file PUT as a chunk", () => {
    assert.equal(isChunkPut("PUT", FILE), false);
  });

  void it("does not treat a GET or a MKCOL under uploads as a chunk PUT", () => {
    assert.equal(isChunkPut("GET", CHUNK), false);
    assert.equal(isChunkPut("MKCOL", "/remote.php/dav/uploads/qa-owner/web-file-upload-abc123"), false);
  });

  void it("refuses a path with an extra segment or a different user area", () => {
    assert.equal(isChunkPut("PUT", "/remote.php/dav/uploads/qa-owner/web-file-upload-abc/00001/extra"), false);
    assert.equal(isChunkPut("PUT", "/remote.php/dav/files/qa-owner/a/b/c"), false);
  });
});

void describe("nc-offline-fault-proxy: the match rules", () => {
  void it("any matches every request", () => {
    assert.equal(matchesPolicy("any", "GET", "/status.php"), true);
  });

  void it("put matches PUT only", () => {
    assert.equal(matchesPolicy("put", "PUT", FILE), true);
    assert.equal(matchesPolicy("put", "GET", FILE), false);
  });

  void it("chunk-put matches chunk PUTs only", () => {
    assert.equal(matchesPolicy("chunk-put", "PUT", CHUNK), true);
    assert.equal(matchesPolicy("chunk-put", "PUT", FILE), false);
  });
});

void describe("nc-offline-fault-proxy: injection and the count", () => {
  void it("passes everything through when the mode is pass", () => {
    assert.equal(shouldInject(PASS_THROUGH, "PUT", CHUNK), false);
  });

  void it("injects on the first matching request and not on a non-matching one", () => {
    assert.equal(shouldInject(faulted("chunk-put"), "PUT", CHUNK), true);
    assert.equal(shouldInject(faulted("chunk-put"), "PUT", FILE), false);
  });

  void it("returns to pass-through after the last injection", () => {
    const once = afterInjection(faulted("any", 1));
    assert.equal(once.remaining, 0);
    assert.equal(once.mode, "pass");
    assert.equal(shouldInject(once, "PUT", CHUNK), false);
  });

  void it("keeps the fault for the remaining count", () => {
    const twice = afterInjection(faulted("any", 3));
    assert.equal(twice.remaining, 2);
    assert.equal(twice.mode, "fault");
  });
});

void describe("nc-offline-fault-proxy: the control policy", () => {
  void it("accepts pass", () => {
    assert.deepEqual(parsePolicy({ mode: "pass" }), PASS_THROUGH);
  });

  void it("accepts a 503 or 500 fault with a match and a count", () => {
    assert.deepEqual(parsePolicy({ mode: "fault", status: 503, match: "chunk-put", remaining: 2 }), {
      mode: "fault",
      status: 503,
      match: "chunk-put",
      remaining: 2,
    });
    assert.equal(parsePolicy({ mode: "fault", status: 500, match: "any", remaining: 1 }).status, 500);
  });

  void it("refuses any other status, match or count", () => {
    assert.throws(() => parsePolicy({ mode: "fault", status: 404, match: "any", remaining: 1 }), /status must be/);
    assert.throws(() => parsePolicy({ mode: "fault", status: 503, match: "all", remaining: 1 }), /match must be/);
    assert.throws(() => parsePolicy({ mode: "fault", status: 503, match: "any", remaining: 0 }), /remaining must be/);
    assert.throws(() => parsePolicy({ mode: "fault", status: 503, match: "any", remaining: 1.5 }), /remaining must be/);
  });

  void it("refuses a body that is not an object or an unknown mode", () => {
    assert.throws(() => parsePolicy("pass"), /must be a JSON object/);
    assert.throws(() => parsePolicy({ mode: "drop" }), /mode must be/);
  });
});
