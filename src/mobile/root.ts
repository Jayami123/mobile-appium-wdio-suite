import { execFile } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

/**
 * `adb root` with a bounded retry. adbd restarts when it goes root, and in run 47547219586 the call failed about 5 s
 * after the emulator reported booted. The adb error text is kept (first line only), each attempt is checked with
 * `adb shell id`, and the attempts are capped. Call this only from the launcher's `onPrepare` (through prepareDevice):
 * `adb root` kills a running UiAutomator2 server.
 */
export interface RootDeps {
  /** Runs adb and returns its output, or throws with adb's own message. */
  adb(args: readonly string[], timeoutMs: number): Promise<string>;
  pause(ms: number): Promise<unknown>;
}

export const ROOT_ATTEMPTS = 4;
export const ROOT_PAUSE_MS = 5_000;

const firstLine = (text: string): string => text.trim().split(/\r?\n/)[0] ?? "";

function runAdb(args: readonly string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("adb", [...args], { encoding: "utf8", timeout: timeoutMs }, (error, stdout, stderr) => {
      if (error) reject(new Error(firstLine(`${stderr}\n${stdout}`) || error.message.split("\n")[0] || "adb failed"));
      else resolve(stdout);
    });
  });
}

const DEFAULT: RootDeps = { adb: runAdb, pause: sleep };

export async function ensureAdbRoot(log: (line: string) => void, deps: RootDeps = DEFAULT): Promise<void> {
  let last = "";
  for (let attempt = 1; attempt <= ROOT_ATTEMPTS; attempt += 1) {
    try {
      const said = firstLine(await deps.adb(["root"], 30_000));
      await deps.adb(["wait-for-device"], 60_000);
      const id = await deps.adb(["shell", "id"], 15_000);
      if (id.includes("uid=0")) {
        log(`adb root: ok on attempt ${String(attempt)} (${said})`);
        return;
      }
      last = `adb shell id is not root after "${said}"`;
    } catch (error) {
      last = error instanceof Error ? firstLine(error.message) : "unknown";
    }
    log(`adb root: attempt ${String(attempt)} of ${String(ROOT_ATTEMPTS)} failed: ${last}`);
    if (attempt < ROOT_ATTEMPTS) await deps.pause(ROOT_PAUSE_MS);
  }
  throw new Error(`adb root failed after ${String(ROOT_ATTEMPTS)} attempts: ${last}`);
}
