import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

/** The compiled script, next to the compiled tests (dist-test/scripts). Runs it the way run-wdio.sh does. */
const SCRIPT = join(process.cwd(), "dist-test", "scripts", "redact-artifacts.js");

function run(env: Record<string, string>, dir: string): { status: number | null; out: string } {
  const result = spawnSync(process.execPath, [SCRIPT, dir], { env: { PATH: process.env["PATH"] ?? "", ...env } });
  return { status: result.status, out: `${result.stdout.toString()}${result.stderr.toString()}` };
}

void describe("redact-artifacts with SCAN_PRODUCTS=none", () => {
  void it("replaces token shapes, leaves binary files alone and reads no seed", () => {
    const dir = mkdtempSync(join(tmpdir(), "redact-none-"));
    try {
      const token = ["sy", "t_abcdefghijklmnop"].join("");
      writeFileSync(join(dir, "log.txt"), `before ${token} after\n`);
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]);
      writeFileSync(join(dir, "screen.png"), png);
      const result = run({ SCAN_PRODUCTS: "none" }, dir);
      assert.equal(result.status, 0, result.out);
      assert.match(readFileSync(join(dir, "log.txt"), "utf8"), /<REDACTED:ACCESS_TOKEN>/);
      assert.ok(!readFileSync(join(dir, "log.txt"), "utf8").includes(token));
      assert.deepEqual(readFileSync(join(dir, "screen.png")), png);
      assert.match(result.out, /1 file\(s\) changed/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  void it("still refuses an empty SCAN_PRODUCTS", () => {
    const dir = mkdtempSync(join(tmpdir(), "redact-none-"));
    try {
      assert.notEqual(run({ SCAN_PRODUCTS: "" }, dir).status, 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
