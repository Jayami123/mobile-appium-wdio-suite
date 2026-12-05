import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { DefectGone, expectDefect } from "./known-bug.js";

void describe("expectDefect", () => {
  void it("passes, and logs the evidence, when the labelled assertion fails", async () => {
    const lines: string[] = [];
    await expectDefect(
      "P3-AF-BUG-001",
      "runs 1 and 2",
      () => Promise.reject(new Error("the app process is not alive")),
      (line) => lines.push(line),
    );
    assert.equal(lines.length, 1);
    assert.match(
      lines[0] ?? "",
      /^P3-AF-BUG-001: failed as expected \(the app process is not alive\); evidence runs 1 and 2$/,
    );
  });

  void it("fails with DefectGone when the labelled assertion passes", async () => {
    await assert.rejects(
      expectDefect(
        "P3-AF-BUG-001",
        "runs 1 and 2",
        () => Promise.resolve(),
        () => undefined,
      ),
      (error: unknown) => error instanceof DefectGone && /no longer reproduces/.test(error.message),
    );
  });

  void it("refuses an empty id or evidence before running anything", async () => {
    let ran = false;
    const run = (): Promise<void> => {
      ran = true;
      return Promise.resolve();
    };
    await assert.rejects(
      expectDefect("", "x", run, () => undefined),
      /id is required/,
    );
    await assert.rejects(
      expectDefect("P3-AF-BUG-001", " ", run, () => undefined),
      /evidence/,
    );
    assert.equal(ran, false);
  });
});
