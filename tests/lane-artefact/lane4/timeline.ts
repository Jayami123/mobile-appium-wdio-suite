// Lane 4 shared helpers. Used by the case specs and by the discovery specs under disc/.
import { browser } from "@wdio/globals";
import { visibleNames } from "../../../src/mobile/artefact/nodes.js";
import { pidOf } from "../../../src/mobile/artefact/process-death.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { clearLogcat, shell } from "../../../src/oracles/adb.js";
import { ARTEFACT, CONTROL, logSlice, saveText, shq, totalPssKb } from "./support.js";
import { type ThreadTicks, tickDelta, threadTicks } from "./cpu.js";
import type { Note } from "./route.js";

/**
 * The "Open with" route for a mind map (lane 4). The fixture caller (its own uid) is started by the shell with the content
 * URI of a generated OPML and the mime text/x-opml; it sends ACTION_VIEW to Artefact. The timeline reads the page source at
 * fixed checkpoints after the start (names, pid, meminfo) and the CPU ticks of every thread of the app since just before the
 * start, so that a parser that runs in the background shows as ticks, whatever the screen shows. Nothing here decides a
 * verdict on its own.
 */

export const CHECKPOINTS_S: readonly number[] = [1, 5, 10, 20, 30, 60];
const TOP_AT_S: ReadonlySet<number> = new Set([5, 30]);

export interface Checkpoint {
  readonly seconds: number;
  readonly pid: number | undefined;
  readonly pssKb: number | undefined;
  readonly names: readonly string[];
  /** CPU ticks (utime + stime) of the app's threads since the start, and the top threads by ticks. */
  readonly cpuTicks: number;
  readonly cpuThreads: readonly { readonly comm: string; readonly delta: number }[];
  readonly top?: string;
}

export interface Timeline {
  readonly checkpoints: readonly Checkpoint[];
  readonly startLines: readonly string[];
  readonly distinctFromFirst: boolean;
  readonly startPid: number | undefined;
}

export interface CallerTarget {
  readonly uri: string;
  readonly mime: string;
  readonly component: "preview" | "main";
}

export interface Start {
  readonly started: number;
  readonly pid: number | undefined;
  readonly ticks: readonly ThreadTicks[];
}

/** Takes the CPU snapshot, clears logcat, starts the caller with the target, and returns the start time. */
export async function startCaller(target: CallerTarget): Promise<Start> {
  const pid = await pidOf(deviceSh, ARTEFACT);
  const ticks = pid === undefined ? [] : await threadTicks(pid);
  await clearLogcat();
  const started = Date.now();
  await shell(
    `am start -n ${CONTROL}/com.p3fixture.CallerActivity --es mode view --es uri ${shq(target.uri)} ` +
      `--es mime ${shq(target.mime)} --es component ${target.component}`,
  );
  return { started, pid, ticks };
}

/** Reads the page source, the process state and the CPU ticks at each checkpoint, measured from the start. Never taps. */
export async function runTimeline(
  dir: string,
  start: Start,
  note: Note,
  checkpoints: readonly number[] = CHECKPOINTS_S,
): Promise<Timeline> {
  const out: Checkpoint[] = [];
  for (const seconds of checkpoints) {
    const wait = start.started + seconds * 1000 - Date.now();
    if (wait > 0) await browser.pause(wait);
    const xml = await browser.getPageSource();
    saveText(dir, `page-${String(seconds)}s.xml`, xml);
    const names = visibleNames(xml);
    const pid = await pidOf(deviceSh, ARTEFACT);
    const pss = await totalPssKb(ARTEFACT);
    const now = pid === undefined ? [] : await threadTicks(pid);
    const delta = tickDelta(start.ticks, now);
    const top = TOP_AT_S.has(seconds)
      ? await shell(`top -H -n 1 -b | grep -E "${String(pid ?? 0)}|PID" | head -30`)
      : undefined;
    out.push({
      seconds,
      pid,
      pssKb: pss,
      names,
      cpuTicks: delta.total,
      cpuThreads: delta.threads.slice(0, 5),
      ...(top === undefined ? {} : { top }),
    });
    note(
      `t=${String(seconds)}s: pid ${String(pid)}, meminfo TOTAL ${String(pss)} kB, cpu ticks since start ${String(delta.total)} (top ${JSON.stringify(delta.threads.slice(0, 3))}), names ${JSON.stringify(names.slice(0, 40))}`,
    );
  }
  const startLines = await logSlice(dir, "logcat.txt", note);
  const first = out[0]?.names.join("|") ?? "";
  const distinctFromFirst = out.some((c) => c.names.join("|") !== first);
  note(`names change after the first checkpoint: ${String(distinctFromFirst)}`);
  return { checkpoints: out, startLines, distinctFromFirst, startPid: start.pid };
}
