import { quoted, type Sh } from "./sh.js";

/**
 * Process death and the file timeline around it (P3-AF-KILL-001, KILL-002, STATE-002; docs/plans/2026-12-06-p3-af-lane1.md,
 * D6). The kill is triggered by a polled signal, never by a sleep, and it counts as "inside the write window" only when
 * the timeline shows the file still changing across the kill.
 */
export interface Sample {
  /** Milliseconds, from the injected clock. */
  readonly t: number;
  /** What was watched, as one string. Equal strings mean nothing changed. */
  readonly sig: string;
}

/**
 * One shell command that prints a line per watched path. A file prints its size and the first 16 hex digits of its
 * SHA-256, or `absent`; a directory (a path ending in `/`) prints the size of every file under it. Run as root, so
 * `/data/data/<package>/...` can be watched. Content is never printed, only sizes and digest prefixes.
 */
export function signatureCommand(paths: readonly string[]): string {
  return paths
    .map((path) => {
      const p = quoted(path.endsWith("/") ? path.slice(0, -1) : path);
      return path.endsWith("/")
        ? `echo "d ${path}"; find ${p} -type f -exec stat -c '%n %s' {} + 2>/dev/null | sort`
        : `if [ -f ${p} ]; then echo "f ${path} $(stat -c %s ${p}) $(sha256sum ${p} | cut -c1-16)"; else echo "f ${path} absent"; fi`;
    })
    .join("; ");
}

export async function sampleSignature(sh: Sh, paths: readonly string[]): Promise<string> {
  return (await sh(signatureCommand(paths))).trim();
}

/** Samples a set of paths in the background, about every `intervalMs`, until `stop()`. Marks are labelled instants. */
export class Timeline {
  readonly samples: Sample[] = [];
  readonly marks: { readonly label: string; readonly t: number }[] = [];
  private running = false;
  private loop: Promise<void> | undefined;

  constructor(
    private readonly sh: Sh,
    private readonly paths: readonly string[],
    private readonly intervalMs = 100,
    private readonly now: () => number = Date.now,
    private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.loop = (async () => {
      while (this.running) {
        const began = this.now();
        try {
          this.samples.push({ t: began, sig: await sampleSignature(this.sh, this.paths) });
        } catch {
          this.samples.push({ t: began, sig: "unreadable" });
        }
        await this.sleep(Math.max(0, this.intervalMs - (this.now() - began)));
      }
    })();
  }

  mark(label: string): number {
    const t = this.now();
    this.marks.push({ label, t });
    return t;
  }

  async stop(): Promise<readonly Sample[]> {
    this.running = false;
    await this.loop;
    return this.samples;
  }

  /** The distinct signatures in order with the first time each was seen: the "hash timeline" of the evidence. */
  changes(): { readonly t: number; readonly sig: string }[] {
    const out: { t: number; sig: string }[] = [];
    for (const s of this.samples) if (out.at(-1)?.sig !== s.sig) out.push({ t: s.t, sig: s.sig });
    return out;
  }
}

export type KillWindow = "inside" | "outside";

/**
 * Did the kill land inside a write? Guard classifier: "outside" unless the evidence is there. "Inside" needs at least
 * three samples, one before and one after the kill, and the watched state still changing at the kill: the last sample
 * before it differs from the first sample after it (the change straddles the kill), or the sample before differs from its
 * predecessor (it was still changing up to the kill). A state that is stable on both sides is outside the window.
 */
export function classifyKillWindow(samples: readonly Sample[], killAtMs: number): KillWindow {
  if (samples.length < 3) return "outside";
  const afterIndex = samples.findIndex((s) => s.t > killAtMs);
  if (afterIndex < 1) return "outside";
  const before = samples[afterIndex - 1];
  const after = samples[afterIndex];
  const earlier = samples[afterIndex - 2];
  if (before === undefined || after === undefined) return "outside";
  if (before.sig === "unreadable" || after.sig === "unreadable") return "outside";
  if (before.sig !== after.sig) return "inside";
  if (earlier !== undefined && earlier.sig !== "unreadable" && earlier.sig !== before.sig) return "inside";
  return "outside";
}

export type KillMethod = "kill-9" | "force-stop";

/** Kills the app process. `kill -9` is a real process death; `force-stop` is the user's "Force stop" in Settings. */
export async function killApp(
  sh: Sh,
  appPackage: string,
  how: KillMethod,
  now: () => number = Date.now,
): Promise<number> {
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(appPackage)) throw new Error("kill: bad package name");
  const at = now();
  if (how === "kill-9") await sh(`kill -9 $(pidof ${appPackage})`);
  else await sh(`am force-stop ${appPackage}`);
  return at;
}

/** The pid of the app, or undefined when it is not running. */
export async function pidOf(sh: Sh, appPackage: string): Promise<number | undefined> {
  // `pidof` exits non-zero when there is no such process, which adb reports as a failure: `; echo` keeps the exit code out.
  const m = /^(\d+)/.exec((await sh(`pidof ${appPackage}; echo`)).trim());
  return m?.[1] === undefined ? undefined : Number(m[1]);
}
