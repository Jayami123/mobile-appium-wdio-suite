import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { parseHits, scanAll, scanDir, type ScanDevice } from "./data-scan.js";

function device(output: string): ScanDevice & { commands: string[]; pushed: string[] } {
  const d = {
    commands: [] as string[],
    pushed: [] as string[],
    shell: (c: string) => {
      d.commands.push(c);
      return Promise.resolve(c.startsWith("find") ? output : "");
    },
    push: (_l: string, r: string) => {
      d.pushed.push(r);
      return Promise.resolve();
    },
  };
  return d;
}

void describe("data-scan", () => {
  void it("keeps only files with a count above zero", () => {
    assert.deepEqual(parseHits("/data/data/x/a:0\n/data/data/x/b:3\njunk\n/data/data/x/c:1"), [
      { file: "/data/data/x/b", count: 3 },
      { file: "/data/data/x/c", count: 1 },
    ]);
  });
  void it("sends the value through a pattern file, never on a command line, and removes the file", async () => {
    const d = device("/data/data/x/b:2");
    const hits = await scanDir(d, "/data/data/x", "p3bw-1-a-secretvalue", "0");
    assert.deepEqual(hits, [{ file: "/data/data/x/b", count: 2 }]);
    assert.ok(d.commands.every((c) => !c.includes("secretvalue")));
    assert.ok(d.commands.some((c) => c.startsWith("rm -f /data/local/tmp/bwscan-0")));
    assert.deepEqual(d.pushed, ["/data/local/tmp/bwscan-0"]);
  });
  void it("refuses a directory outside /data and a bad id", async () => {
    await assert.rejects(scanDir(device(""), "/sdcard", "v", "0"), /outside \/data/);
    await assert.rejects(scanDir(device(""), "/data/data/x", "v", "a b"), /alphanumeric/);
  });
  void it("reports per value label", async () => {
    const out = await scanAll(device("/data/data/x/a:1"), ["/data/data/x"], { name: "v1", password: "v2" });
    assert.deepEqual(Object.keys(out), ["name", "password"]);
  });
  void it("a failed removal of the pattern file is labelled", async () => {
    const d: ScanDevice = {
      push: () => Promise.resolve(),
      shell: (c) => (c.startsWith("rm") ? Promise.reject(new Error("x")) : Promise.resolve("")),
    };
    await assert.rejects(scanDir(d, "/data/data/x", "v", "0"), /CLEANUP FAILED: data-scan/);
  });
});
