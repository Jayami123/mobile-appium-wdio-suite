import { shell } from "../../oracles/adb.js";

/**
 * Airplane mode and clipboard-state helpers (D11, D10). `cmd connectivity airplane-mode` is [UNVERIFIED] on this image: the
 * fallback is `svc wifi` and `svc data`. Offline is proven by a failed request from the device, not by a sleep.
 */
export async function setAirplane(on: boolean): Promise<string> {
  try {
    return (await shell(`cmd connectivity airplane-mode ${on ? "enable" : "disable"}`)).trim() || "ok";
  } catch {
    const wifi = on ? "disable" : "enable";
    await shell(`svc wifi ${wifi}`);
    await shell(`svc data ${wifi}`);
    return `fallback svc ${wifi}`;
  }
}

/** True only when a ping to the host (10.0.2.2) answers. Any failure is "not reachable" (the cautious answer for "online"). */
export async function hostReachable(): Promise<boolean> {
  try {
    return /1 received|1 packets received/.test(await shell("ping -c 1 -W 2 10.0.2.2"));
  } catch {
    return false;
  }
}

export interface ClipboardReader {
  read(): Promise<string | undefined>;
}

/** Polls a reader until `done(value)` or the limit. Returns the elapsed ms at the first time `done` held, or undefined. */
export async function pollClipboard(
  reader: ClipboardReader,
  done: (value: string | undefined) => boolean,
  limitMs: number,
  intervalMs = 2_000,
  now: () => number = Date.now,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<number | undefined> {
  const start = now();
  for (;;) {
    if (done(await reader.read())) return now() - start;
    if (now() - start >= limitMs) return undefined;
    await sleep(intervalMs);
  }
}
