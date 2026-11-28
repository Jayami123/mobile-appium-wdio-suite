import { execFile } from "node:child_process";

/** Typed adb wrappers for the primitives used by the smoke spec. Only the commands proven in the probe rounds. */

const SAFE_INPUT = /^[A-Za-z0-9_\-.:/]+$/;

/** Escapes text for `adb shell input text`. Refuses characters outside the proven-safe set rather than guessing. */
export function escapeInputText(text: string): string {
  if (!SAFE_INPUT.test(text)) throw new Error("escapeInputText: text contains characters outside the safe set");
  return text;
}

export function adb(args: readonly string[], timeoutMs = 60_000): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    execFile(
      "adb",
      [...args],
      { encoding: "buffer", timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 },
      (error, stdout) => {
        if (error) {
          reject(new Error(`adb ${args[0] ?? ""} failed`));
          return;
        }
        resolve(stdout);
      },
    );
  });
}

export async function shell(command: string): Promise<string> {
  return (await adb(["shell", command])).toString("utf8");
}

export async function tap(x: number, y: number): Promise<void> {
  await shell(`input tap ${String(Math.round(x))} ${String(Math.round(y))}`);
}

export async function typeText(text: string): Promise<void> {
  await shell(`input text ${escapeInputText(text)}`);
}

export async function keyEvent(code: number): Promise<void> {
  await shell(`input keyevent ${String(code)}`);
}

export async function clearLogcat(): Promise<void> {
  await adb(["logcat", "-c"]);
}

export async function dumpLogcat(): Promise<Buffer> {
  return adb(["logcat", "-d"]);
}

export async function screenshot(): Promise<Buffer> {
  return adb(["exec-out", "screencap", "-p"]);
}
