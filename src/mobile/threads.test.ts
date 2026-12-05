import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { captureThreadStacks, hasMainThread } from "./threads.js";

const DUMP = '----- pid 42 -----\n"main" prio=5 tid=1 Native\n  at android.os.MessageQueue.nativePollOnce\n';

/** Answers by the first matching command prefix; anything else fails like a non-zero adb exit. */
function fake(answers: Record<string, string | string[]>) {
  const calls: string[] = [];
  const run = (args: readonly string[]): Promise<Buffer> => {
    const command = args.slice(1).join(" ");
    calls.push(command);
    const answer = answers[command];
    const next = Array.isArray(answer) ? answer.shift() : answer;
    return next === undefined ? Promise.reject(new Error("adb shell failed")) : Promise.resolve(Buffer.from(next));
  };
  return { calls, run };
}

async function capture(answers: Record<string, string | string[]>) {
  const dir = mkdtempSync(join(tmpdir(), "threads-"));
  const lines: string[] = [];
  const adb = fake(answers);
  try {
    const file = await captureThreadStacks(dir, "io.example.app", (line) => lines.push(line), {
      run: adb.run,
      pause: () => Promise.resolve(),
    });
    const saved = file === undefined ? undefined : readFileSync(join(dir, file), "utf8");
    return { saved, lines, calls: adb.calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const rooted = { id: "uid=0(root)", "pidof io.example.app": "42\n" };

void describe("captureThreadStacks", () => {
  void it("saves the debuggerd dump", async () => {
    const result = await capture({ ...rooted, "debuggerd -j 42": DUMP });
    assert.equal(result.saved, DUMP);
    assert.ok(!result.calls.includes("kill -3 42"));
  });

  void it("falls back to kill -3 and reads only the new trace file", async () => {
    const result = await capture({
      ...rooted,
      "ls /data/anr": "old\n",
      "kill -3 42": "",
      "ls -t /data/anr": "trace_01\nold\n",
      "cat /data/anr/trace_01": DUMP,
    });
    assert.equal(result.saved, DUMP);
  });

  void it("only logs when adb shell is not root, and never calls adb root", async () => {
    const result = await capture({ id: "uid=2000(shell)" });
    assert.equal(result.saved, undefined);
    assert.deepEqual(result.calls, ["id"]);
    assert.match(result.lines.join("\n"), /not captured, adb shell is not root/);
  });

  void it("only logs when the app is gone or nothing can be dumped", async () => {
    const gone = await capture({ id: "uid=0(root)" });
    assert.match(gone.lines.join("\n"), /no running process/);
    const refused = await capture(rooted);
    assert.equal(refused.saved, undefined);
    assert.match(refused.lines.join("\n"), /debuggerd and kill -3 failed/);
  });

  void it("recognises a dump by its main thread", () => {
    assert.ok(hasMainThread(DUMP));
    assert.ok(!hasMainThread("debuggerd: failed to get tombstoned pipe"));
  });
});
