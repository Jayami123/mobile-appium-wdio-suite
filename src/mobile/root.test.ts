import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { ensureAdbRoot, ROOT_ATTEMPTS, type RootDeps } from "./root.js";

function fake(script: (call: number, args: readonly string[]) => string): {
  deps: RootDeps;
  calls: string[];
  lines: string[];
  pauses: number[];
} {
  const calls: string[] = [];
  const pauses: number[] = [];
  let count = 0;
  const deps: RootDeps = {
    adb: (args) => {
      calls.push(args.join(" "));
      count += 1;
      try {
        return Promise.resolve(script(count, args));
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
    },
    pause: (ms) => Promise.resolve(void pauses.push(ms)),
  };
  return { deps, calls, lines: [], pauses };
}

void describe("ensureAdbRoot", () => {
  void it("succeeds at once when the shell is root", async () => {
    const f = fake((_n, args) => (args[0] === "shell" ? "uid=0(root) gid=0(root)" : "restarting adbd as root\n"));
    const lines: string[] = [];
    await ensureAdbRoot((l) => lines.push(l), f.deps);
    assert.deepEqual(f.calls, ["root", "wait-for-device", "shell id"]);
    assert.equal(f.pauses.length, 0);
    assert.match(lines[0] ?? "", /ok on attempt 1/);
  });

  void it("keeps the adb error text and retries while adbd restarts", async () => {
    let roots = 0;
    const f = fake((_n, args) => {
      if (args[0] === "root") {
        roots += 1;
        if (roots < 3) throw new Error("adb: unable to connect for root: closed");
        return "restarting adbd as root";
      }
      return args[0] === "shell" ? "uid=0(root)" : "";
    });
    const lines: string[] = [];
    await ensureAdbRoot((l) => lines.push(l), f.deps);
    assert.equal(roots, 3);
    assert.equal(f.pauses.length, 2);
    assert.ok(lines.some((l) => l.includes("unable to connect for root: closed")));
  });

  void it("does not accept a shell that is not root", async () => {
    const f = fake((_n, args) =>
      args[0] === "shell" ? "uid=2000(shell)" : "adbd cannot run as root in production builds",
    );
    await assert.rejects(
      ensureAdbRoot(() => undefined, f.deps),
      /failed after 4 attempts: adb shell id is not root/,
    );
    assert.equal(f.calls.filter((c) => c === "root").length, ROOT_ATTEMPTS);
  });

  void it("stops after the cap and says why", async () => {
    const f = fake(() => {
      throw new Error("device offline");
    });
    await assert.rejects(
      ensureAdbRoot(() => undefined, f.deps),
      /after 4 attempts: device offline/,
    );
    assert.equal(f.pauses.length, ROOT_ATTEMPTS - 1);
  });
});
