import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { FIXTURE_ALL_PACKAGES, FIXTURE_PACKAGES, fixtureApkPath, parseFixtureManifest } from "./fixture-app.js";

const SHA = "2192cdd5869e22b6edb6c119bf79336c16de0fb0dddfb71f83a0bdccd7ef03a7";

function manifest(entry: Record<string, unknown>): string {
  return JSON.stringify({ apks: [entry] });
}

const GOOD = { package: "com.p3victim.phish", file: "com.p3victim.phish.apk", size: 12713, sha256: SHA };

void describe("FIXTURE_PACKAGES", () => {
  void it("holds the four package ids", () => {
    assert.deepEqual(FIXTURE_ALL_PACKAGES, [
      "com.p3victim.phish",
      "org.other.phish",
      "com.p3probe.control",
      "com.p3probe.sender",
    ]);
    assert.equal(FIXTURE_PACKAGES.control, "com.p3probe.control");
    assert.equal(FIXTURE_PACKAGES.sender, "com.p3probe.sender");
  });
});

void describe("parseFixtureManifest", () => {
  void it("parses a manifest in the shape build-fixture.sh writes", () => {
    const text = JSON.stringify({ apks: [GOOD, { ...GOOD, package: "org.other.phish", file: "org.other.phish.apk" }] });
    const apks = parseFixtureManifest(text);
    assert.equal(apks.length, 2);
    assert.deepEqual(apks[0], {
      packageName: "com.p3victim.phish",
      file: "com.p3victim.phish.apk",
      size: 12713,
      sha256: SHA,
    });
  });
  void it("refuses invalid JSON and an empty list", () => {
    assert.throws(() => parseFixtureManifest("{"), /not valid JSON/);
    assert.throws(() => parseFixtureManifest('{"apks":[]}'), /non-empty/);
    assert.throws(() => parseFixtureManifest("null"), /non-empty/);
  });
  void it("refuses a bad size, sha256, file or package id", () => {
    assert.throws(() => parseFixtureManifest(manifest({ ...GOOD, size: 0 })), /bad size/);
    assert.throws(() => parseFixtureManifest(manifest({ ...GOOD, size: "12713" })), /bad size/);
    assert.throws(() => parseFixtureManifest(manifest({ ...GOOD, sha256: SHA.toUpperCase() })), /bad sha256/);
    assert.throws(() => parseFixtureManifest(manifest({ ...GOOD, sha256: SHA.slice(1) })), /bad sha256/);
    assert.throws(() => parseFixtureManifest(manifest({ ...GOOD, file: "../x.apk" })), /bad file/);
    assert.throws(() => parseFixtureManifest(manifest({ ...GOOD, package: "NotAPackage" })), /invalid package id/);
  });
  void it("refuses a duplicate package", () => {
    assert.throws(() => parseFixtureManifest(JSON.stringify({ apks: [GOOD, GOOD] })), /duplicate/);
  });
});

void describe("fixtureApkPath", () => {
  void it("joins the out dir and the file", () => {
    const [entry] = parseFixtureManifest(manifest(GOOD));
    assert.ok(entry);
    assert.equal(fixtureApkPath("/out", entry), "/out/com.p3victim.phish.apk");
  });
});
