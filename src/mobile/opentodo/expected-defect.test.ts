import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { expectDefect } from "./expected-defect.js";

void describe("expectDefect", () => {
  const lines: string[] = [];
  const log = (l: string): void => {
    lines.push(l);
  };

  void it("passes and records the defect while the correct-behaviour assertion still fails", async () => {
    const result = await expectDefect(
      "P3-OT-BUG-2",
      "runs 1, 2",
      () => {
        assert.equal("", "typed", "text lost");
      },
      log,
    );
    assert.deepEqual(result, { kind: "expected-defect", id: "P3-OT-BUG-2", evidence: "runs 1, 2" });
    assert.match(lines.join("\n"), /EXPECTED DEFECT P3-OT-BUG-2 observed: text lost/);
  });

  void it("INVERSION: fails when the correct behaviour holds, so a fixed bug is noticed", async () => {
    await assert.rejects(
      expectDefect("P3-OT-BUG-2", "runs 1, 2", () => Promise.resolve(), log),
      /NO LONGER FAILS/,
    );
  });

  void it("does not absorb an error that is not an assertion (a timeout is not the bug)", async () => {
    await assert.rejects(
      expectDefect(
        "P3-OT-BUG-2",
        "runs 1, 2",
        () => {
          throw new Error("adb shell failed");
        },
        log,
      ),
      /adb shell failed/,
    );
  });

  void it("refuses an empty id or empty evidence", async () => {
    await assert.rejects(
      expectDefect("", "runs", () => Promise.resolve(), log),
      /id is required/,
    );
    await assert.rejects(
      expectDefect("P3-OT-BUG-1", " ", () => Promise.resolve(), log),
      /evidence/,
    );
  });
});
