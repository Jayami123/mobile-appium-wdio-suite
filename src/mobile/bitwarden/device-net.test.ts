import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { pollClipboard } from "./device-net.js";

void describe("pollClipboard", () => {
  void it("returns the elapsed time when the condition holds, undefined at the limit", async () => {
    let t = 0;
    const reads = ["secret", "secret", ""];
    const reader = { read: () => Promise.resolve(reads.shift()) };
    const sleep = (ms: number): Promise<void> => {
      t += ms;
      return Promise.resolve();
    };
    assert.equal(
      await pollClipboard(
        reader,
        (v) => v === "",
        30_000,
        2_000,
        () => t,
        sleep,
      ),
      4_000,
    );
    t = 0;
    const never = { read: () => Promise.resolve("secret") };
    assert.equal(
      await pollClipboard(
        never,
        (v) => v === "",
        6_000,
        2_000,
        () => t,
        sleep,
      ),
      undefined,
    );
  });
});
