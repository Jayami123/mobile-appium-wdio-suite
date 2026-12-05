import { strict as assert } from "node:assert";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { captureFailure, CAPTURES } from "./capture.js";

void describe("captureFailure", () => {
  void it("keeps going when one command and the page source fail", async () => {
    const dir = mkdtempSync(join(tmpdir(), "capture-"));
    try {
      const saved = await captureFailure(dir, {
        run: (args) =>
          args.includes("logcat") ? Promise.reject(new Error("adb logcat failed")) : Promise.resolve(Buffer.from("ok")),
        pageSource: () => Promise.reject(new Error("session is gone")),
      });
      assert.equal(saved.length, CAPTURES.length - 1);
      assert.equal(readFileSync(join(dir, "top.txt"), "utf8"), "ok");
      assert.equal(readFileSync(join(dir, "logcat.txt.missing"), "utf8"), "adb logcat failed\n");
      assert.equal(existsSync(join(dir, "page-source.xml.missing")), true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
