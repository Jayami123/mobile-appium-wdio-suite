import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { selectPins } from "./select.js";
import { type ApkPin, type PinsFile } from "./verify.js";

function pin(product: string): ApkPin {
  return {
    product,
    version: "0.0.0",
    sourceRepo: "https://example.invalid/repo",
    tag: "v0",
    assetName: `${product}.apk`,
    downloadUrl: "https://example.invalid/a.apk",
    size: 1,
    sha256: "0".repeat(64),
    githubDigest: `sha256:${"0".repeat(64)}`,
    packageName: null,
    launchActivity: null,
  };
}

const PINS: PinsFile = { apps: { alpha: pin("alpha"), beta: pin("beta"), gamma: pin("gamma") } };
const names = (pins: ApkPin[]): string[] => pins.map((p) => p.product);

void describe("selectPins", () => {
  void it("returns every pin when only is undefined", () => {
    assert.deepEqual(names(selectPins(PINS, undefined)), ["alpha", "beta", "gamma"]);
  });

  void it("returns every pin when only is an empty string", () => {
    assert.deepEqual(names(selectPins(PINS, "")), ["alpha", "beta", "gamma"]);
  });

  void it("returns one pin for one key", () => {
    assert.deepEqual(names(selectPins(PINS, "beta")), ["beta"]);
  });

  void it("returns two pins in the order given", () => {
    assert.deepEqual(names(selectPins(PINS, "gamma,alpha")), ["gamma", "alpha"]);
  });

  void it("throws and names the unknown key", () => {
    assert.throws(() => selectPins(PINS, "alpha,nope"), { message: "pins: unknown app key nope" });
  });

  void it("trims whitespace around keys", () => {
    assert.deepEqual(names(selectPins(PINS, "  alpha ,  beta  ")), ["alpha", "beta"]);
  });

  void it("accepts duplicate keys", () => {
    assert.deepEqual(names(selectPins(PINS, "alpha,alpha")), ["alpha", "alpha"]);
  });

  void it("treats a whitespace-only string as all pins", () => {
    assert.deepEqual(names(selectPins(PINS, "   ")), ["alpha", "beta", "gamma"]);
  });

  void it("rejects an inherited property name as an unknown key", () => {
    assert.throws(() => selectPins(PINS, "toString"), { message: "pins: unknown app key toString" });
  });
});
