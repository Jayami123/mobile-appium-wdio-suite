import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { adb } from "../oracles/adb.js";

/** Failure evidence taken through adb only, so it still works when Appium or the session is gone. */
export const CAPTURES: readonly { readonly file: string; readonly args: readonly string[] }[] = [
  { file: "screen.png", args: ["exec-out", "screencap", "-p"] },
  { file: "logcat.txt", args: ["logcat", "-d", "-t", "400"] },
  { file: "window.txt", args: ["shell", "dumpsys", "window"] },
  { file: "activity-top.txt", args: ["shell", "dumpsys", "activity", "top"] },
  { file: "top.txt", args: ["shell", "top", "-b", "-n", "1", "-H"] },
  { file: "loadavg.txt", args: ["shell", "cat", "/proc/loadavg"] },
];

const TIMEOUT_MS = 15_000;

export interface CaptureSources {
  readonly run?: (args: readonly string[], timeoutMs: number) => Promise<Buffer>;
  /** Appium's page source, saved when it still works. */
  readonly pageSource?: () => Promise<string>;
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("capture timed out"));
    }, ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

/** Never throws: a capture that fails leaves a `.missing` note, so it cannot hide the test failure. */
export async function captureFailure(dir: string, sources: CaptureSources = {}): Promise<string[]> {
  const run = sources.run ?? adb;
  const saved: string[] = [];
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    return saved;
  }
  const jobs: { file: string; read: () => Promise<Buffer | string> }[] = CAPTURES.map((capture) => ({
    file: capture.file,
    read: () => run(capture.args, TIMEOUT_MS),
  }));
  const pageSource = sources.pageSource;
  if (pageSource !== undefined) jobs.push({ file: "page-source.xml", read: pageSource });
  for (const job of jobs) {
    try {
      writeFileSync(join(dir, job.file), await withTimeout(job.read(), TIMEOUT_MS));
      saved.push(job.file);
    } catch (error) {
      const reason = error instanceof Error ? (error.message.split("\n")[0] ?? "") : "unknown";
      try {
        writeFileSync(join(dir, `${job.file}.missing`), `${reason}\n`);
      } catch {
        // nothing left to record it in
      }
    }
  }
  return saved;
}
