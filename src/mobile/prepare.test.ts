import { strict as assert } from "node:assert";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { prepareDevice, type PrepareDeps } from "./prepare.js";
import type { Lane } from "./lane.js";

async function calls(lane: Lane): Promise<string[]> {
  const seen: string[] = [];
  const deps: PrepareDeps = {
    disableImePrompt: () => Promise.resolve(void seen.push("ime")),
    caCertPath: () => "/x/ca.crt",
    installCa: (path) => Promise.resolve(void seen.push(`ca ${path}`)),
    ensureRoot: () => Promise.resolve(void seen.push("root")),
  };
  await prepareDevice(lane, () => undefined, deps);
  return seen;
}

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sources(path);
    return path.endsWith(".ts") && !path.endsWith(".test.ts") ? [path] : [];
  });
}

void describe("prepareDevice", () => {
  void it("installs the CA for Element X only", async () => {
    assert.deepEqual(await calls("elementx"), ["ime", "ca /x/ca.crt"]);
    assert.deepEqual(await calls("opentodo"), ["ime"]);
  });

  void it("takes the root shell for Artefact only", async () => {
    assert.deepEqual(await calls("artefact"), ["ime", "root"]);
  });
});

void describe("adb root ordering (before any Appium session)", () => {
  void it("only prepare.ts installs the CA, and only device.ts runs adb root", () => {
    const files = [...sources("src"), ...sources("tests")].map((path) => path.replaceAll("\\", "/"));
    const using = (pattern: RegExp): string[] => files.filter((path) => pattern.test(readFileSync(path, "utf8")));
    assert.deepEqual(using(/\binstallUserCa\b/).sort(), ["src/mobile/device.ts", "src/mobile/prepare.ts"]);
    assert.deepEqual(using(/\[\s*"root"\s*\]/), ["src/mobile/device.ts"]);
    // The OpenTodo lane jobs root the emulator in scripts/ci/ot-root.sh, which runs this entry before run-wdio.sh starts Appium.
    assert.deepEqual(using(/\benableAdbRoot\b/).sort(), [
      "src/mobile/device.ts",
      "src/mobile/opentodo/root-cli.ts",
      "src/mobile/prepare.ts",
    ]);
    assert.deepEqual(using(/\bprepareDevice\(/), ["src/mobile/prepare.ts"]);
  });

  void it("wdio.conf.ts calls prepareDevice from onPrepare and from no session hook", () => {
    const config = readFileSync("wdio.conf.ts", "utf8");
    assert.equal(config.match(/\bprepareDevice\(/g)?.length, 1);
    const at = (text: string): number => config.indexOf(text);
    assert.ok(at("onPrepare:") !== -1 && at("onPrepare:") < at("await prepareDevice("));
    assert.ok(at("await prepareDevice(") < at("afterTest:"), "prepareDevice must sit inside onPrepare");
  });
});
