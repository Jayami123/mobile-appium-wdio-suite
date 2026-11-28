import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  assertSmokeFolder,
  basicAuthorization,
  davUrl,
  isSmokeFolderName,
  newSmokeFolderName,
  ownerFilesBase,
} from "./webdav.js";

void describe("basicAuthorization", () => {
  void it("encodes user and password as Basic base64", () => {
    assert.equal(basicAuthorization("qa-owner", "pw"), `Basic ${Buffer.from("qa-owner:pw").toString("base64")}`);
  });

  void it("refuses an empty user or password", () => {
    assert.throws(() => basicAuthorization("", "pw"), /required/);
    assert.throws(() => basicAuthorization("qa-owner", ""), /required/);
  });
});

void describe("smoke folder names", () => {
  void it("creates names that pass the isolation pattern", () => {
    const name = newSmokeFolderName(() => Buffer.from("a1b2c3d4e5f6", "hex"));
    assert.equal(name, "lane0-smoke-a1b2c3d4e5f6");
    assert.equal(isSmokeFolderName(name), true);
    assert.doesNotThrow(() => {
      assertSmokeFolder(name);
    });
  });

  void it("rejects names outside the smoke prefix or with unsafe characters", () => {
    assert.equal(isSmokeFolderName("Joplin"), false);
    assert.equal(isSmokeFolderName("lane0-smoke-../etc"), false);
    assert.throws(() => {
      assertSmokeFolder("Documents");
    }, /not an isolated smoke folder/);
  });
});

void describe("davUrl", () => {
  void it("encodes each segment and keeps the base intact", () => {
    assert.equal(
      davUrl("http://10.0.2.2:8080/remote.php/dav/files/qa-owner/", "lane0-smoke-x/file name.bin"),
      "http://10.0.2.2:8080/remote.php/dav/files/qa-owner/lane0-smoke-x/file%20name.bin",
    );
  });

  void it("refuses path traversal", () => {
    assert.throws(() => davUrl("http://h/base", "a/../b"), /traversal/);
  });
});

void describe("ownerFilesBase", () => {
  void it("builds the owner files root for an origin", () => {
    assert.equal(ownerFilesBase("http://127.0.0.1:8080/"), "http://127.0.0.1:8080/remote.php/dav/files/qa-owner");
  });
});
