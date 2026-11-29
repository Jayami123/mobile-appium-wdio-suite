import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertLaneFolder,
  isLaneFolderName,
  laneFolderName,
  laneFoldersToSweep,
  newLaneFolderName,
} from "./nc-offline-folder.js";

void describe("nc-offline-folder: names", () => {
  void it("builds lane1-<case>-<hex>", () => {
    assert.equal(laneFolderName("off-001", "0a1b2c3d"), "lane1-off-001-0a1b2c3d");
  });

  void it("accepts a fresh name from the injected random source", () => {
    const fixed = (n: number): Buffer => Buffer.alloc(n, 0xab);
    assert.equal(newLaneFolderName("off-002", fixed), "lane1-off-002-abababababab");
  });

  void it("rejects uppercase, underscores, dots and path segments", () => {
    assert.equal(isLaneFolderName("lane1-OFF-001-0a1b2c3d"), false);
    assert.equal(isLaneFolderName("lane1-off_001-0a1b2c3d"), false);
    assert.equal(isLaneFolderName("lane1-off-001-0a1b2c3d.txt"), false);
    assert.equal(isLaneFolderName("lane1-../etc-0a1b2c3d"), false);
  });

  void it("rejects the sibling and smoke prefixes", () => {
    assert.equal(isLaneFolderName("lane0-smoke-0a1b2c3d"), false);
    assert.equal(isLaneFolderName("lane4-jop-sync-0a1b2c3d"), false);
  });

  void it("rejects a hex suffix that is too short or not hex", () => {
    assert.equal(isLaneFolderName("lane1-off-001-0a1b"), false);
    assert.equal(isLaneFolderName("lane1-off-001-zzzzzzzz"), false);
  });

  void it("refuses to build a name from a bad case token", () => {
    assert.throws(() => laneFolderName("Off-001", "0a1b2c3d"), /not allowed/);
    assert.throws(() => laneFolderName("off-001", "xyz"), /not allowed/);
  });

  void it("asserts before any write or delete", () => {
    assert.doesNotThrow(() => {
      assertLaneFolder("lane1-net-0a1b2c3d");
    });
    assert.throws(() => {
      assertLaneFolder("Documents");
    }, /not a lane1 isolation folder name/);
  });
});

void describe("nc-offline-folder: the final sweep", () => {
  void it("sweeps only valid lane1 names", () => {
    const listing = [
      "Documents",
      "Photos",
      "lane1-off-001-0a1b2c3d",
      "lane1-OFF-001-0a1b2c3d",
      "lane0-smoke-0a1b2c3d",
      "lane1-net-cafe0001",
    ];
    assert.deepEqual(laneFoldersToSweep(listing), ["lane1-off-001-0a1b2c3d", "lane1-net-cafe0001"]);
  });
});
