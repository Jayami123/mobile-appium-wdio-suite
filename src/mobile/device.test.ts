import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { type AdbRootDeps, caListingOk, enableAdbRoot } from "./device.js";

void describe("caListingOk", () => {
  void it("accepts owner system, mode 644", () => {
    const ok = "-rw-r--r-- 1 system system u:object_r:user_profile_data_file:s0 1342 2026-12-04 18:40 7d6fca86.0";
    assert.equal(caListingOk(ok, "7d6fca86"), true);
  });

  void it("rejects another owner, another mode or another hash", () => {
    const wrongOwner = "-rw------- 1 root root u:object_r:x:s0 1 2026-12-04 18:40 7d6fca86.0";
    const wrongHash = "-rw-r--r-- 1 system system u:object_r:x:s0 1 2026-12-04 18:40 aaaaaaaa.0";
    assert.equal(caListingOk(wrongOwner, "7d6fca86"), false);
    assert.equal(caListingOk(wrongHash, "7d6fca86"), false);
  });
});

type Reply = string | Error;

/** Scripted adb: replies are consumed in call order; every call is recorded. */
function scripted(replies: Reply[]): { deps: AdbRootDeps; calls: string[]; sleeps: number[] } {
  const calls: string[] = [];
  const sleeps: number[] = [];
  const deps: AdbRootDeps = {
    run: (args) => {
      calls.push(args.join(" "));
      const next = replies.shift();
      if (next === undefined) return Promise.reject(new Error("script ran out"));
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    },
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
  };
  return { deps, calls, sleeps };
}

const ROOT_ID = "uid=0(root) gid=0(root) groups=0(root)";
const SHELL_ID = "uid=2000(shell) gid=2000(shell) groups=2000(shell)";

void describe("enableAdbRoot", () => {
  void it("succeeds on the first call without sleeping", async () => {
    const { deps, calls, sleeps } = scripted(["restarting adbd as root", "", ROOT_ID]);
    const log: string[] = [];
    await enableAdbRoot((l) => log.push(l), deps, 3, 2000);
    assert.deepEqual(calls, ["root", "wait-for-device", "shell id"]);
    assert.deepEqual(sleeps, []);
    assert.match(log.join("\n"), /ok on attempt 1 of 3/);
  });

  void it("retries after a failure, keeps the failure text in the log and sleeps the delay once", async () => {
    const { deps, calls, sleeps } = scripted([
      new Error("adb: unable to connect: adbd is restarting"),
      "",
      "",
      ROOT_ID,
    ]);
    const log: string[] = [];
    await enableAdbRoot((l) => log.push(l), deps, 3, 2000);
    assert.deepEqual(calls, ["root", "root", "wait-for-device", "shell id"]);
    assert.deepEqual(sleeps, [2000]);
    const text = log.join("\n");
    assert.match(text, /attempt 1 of 3 failed: adb: unable to connect: adbd is restarting/);
    assert.match(text, /ok on attempt 2 of 3/);
  });

  void it("throws an error holding every attempt's text when all attempts fail", async () => {
    const { deps, sleeps } = scripted([new Error("first text"), new Error("second text"), new Error("third text")]);
    await assert.rejects(
      enableAdbRoot(() => undefined, deps, 3, 2000),
      (error: Error) => {
        assert.match(error.message, /failed after 3 attempts/);
        assert.match(error.message, /attempt 1: first text/);
        assert.match(error.message, /attempt 2: second text/);
        assert.match(error.message, /attempt 3: third text/);
        return true;
      },
    );
    assert.deepEqual(sleeps, [2000, 2000]);
  });

  void it("counts an id without uid=0 as a failed attempt", async () => {
    const { deps, calls } = scripted(["adbd cannot run as root in production builds", "", SHELL_ID, "", "", ROOT_ID]);
    const log: string[] = [];
    await enableAdbRoot((l) => log.push(l), deps, 3, 0);
    assert.equal(calls.filter((c) => c === "root").length, 2);
    assert.match(log.join("\n"), /did not show uid=0 \(root said: adbd cannot run as root in production builds/);
  });

  void it("fails when every id lacks uid=0", async () => {
    const { deps } = scripted(["", "", SHELL_ID, "", "", SHELL_ID]);
    await assert.rejects(
      enableAdbRoot(() => undefined, deps, 2, 0),
      /failed after 2 attempts.*uid=2000\(shell\)/,
    );
  });
});
