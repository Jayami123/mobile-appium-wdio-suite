// TEMPORARY discovery, removed before the PR is marked ready.
import { browser } from "@wdio/globals";
import { visibleNames } from "../../../../src/mobile/artefact/nodes.js";
import { pidOf } from "../../../../src/mobile/artefact/process-death.js";
import { deviceSh } from "../../../../src/mobile/artefact/sh.js";
import { clearLogcat, shell } from "../../../../src/oracles/adb.js";
import { ARTEFACT, CONTROL, logSlice, saveText, shq, totalPssKb } from "./support.js";
import type { Note } from "./route.js";

/**
 * TEMPORARY discovery: the "Open with" route for a mind map (lane 4, round 2). The fixture caller (its own uid) is started
 * by the shell with the content URI of a generated OPML and the mime text/x-opml; it sends ACTION_VIEW to Artefact. The
 * timeline then reads the page source at fixed checkpoints after the start, so that the time to a visible mind map and the
 * error or loading states can be read from the dumps. Each checkpoint records the pid, the visible node names and, at
 * two checkpoints, `top -H -n1` lines. Nothing here decides a verdict; the names are compared between checkpoints.
 */

export const CHECKPOINTS_S: readonly number[] = [1, 2, 5, 10, 20, 30];
const TOP_AT_S: ReadonlySet<number> = new Set([5, 20]);

export interface Checkpoint {
  readonly seconds: number;
  readonly pid: number | undefined;
  readonly pssKb: number | undefined;
  readonly names: readonly string[];
  readonly top?: string;
}

export interface Timeline {
  readonly checkpoints: readonly Checkpoint[];
  readonly startLines: readonly string[];
  readonly distinctFromFirst: boolean;
}

export interface CallerTarget {
  readonly uri: string;
  readonly mime: string;
  readonly component: "preview" | "main";
}

/** Clears logcat, starts the caller with the target, and returns the start time in epoch milliseconds. */
export async function startCaller(target: CallerTarget): Promise<number> {
  await clearLogcat();
  const started = Date.now();
  await shell(
    `am start -n ${CONTROL}/com.p3fixture.CallerActivity --es mode view --es uri ${shq(target.uri)} ` +
      `--es mime ${shq(target.mime)} --es component ${target.component}`,
  );
  return started;
}

/** Reads the page source and the process state at each checkpoint, measured from `started`. Never taps. */
export async function runTimeline(
  dir: string,
  started: number,
  note: Note,
  checkpoints: readonly number[] = CHECKPOINTS_S,
): Promise<Timeline> {
  const out: Checkpoint[] = [];
  for (const seconds of checkpoints) {
    const wait = started + seconds * 1000 - Date.now();
    if (wait > 0) await browser.pause(wait);
    const xml = await browser.getPageSource();
    saveText(dir, `page-${String(seconds)}s.xml`, xml);
    const names = visibleNames(xml);
    const pid = await pidOf(deviceSh, ARTEFACT);
    const pss = await totalPssKb(ARTEFACT);
    const top = TOP_AT_S.has(seconds)
      ? await shell(`top -H -n 1 -b | grep -E "${String(pid ?? 0)}|PID" | head -30`)
      : undefined;
    out.push({ seconds, pid, pssKb: pss, names, ...(top === undefined ? {} : { top }) });
    note(
      `t=${String(seconds)}s: pid ${String(pid)}, meminfo TOTAL ${String(pss)} kB, names ${JSON.stringify(names.slice(0, 40))}`,
    );
  }
  const startLines = await logSlice(dir, "logcat.txt", note);
  const first = out[0]?.names.join("|") ?? "";
  const distinctFromFirst = out.some((c) => c.names.join("|") !== first);
  note(`names change after the first checkpoint: ${String(distinctFromFirst)}`);
  return { checkpoints: out, startLines, distinctFromFirst };
}
