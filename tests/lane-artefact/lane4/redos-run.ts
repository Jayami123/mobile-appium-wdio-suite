import { browser } from "@wdio/globals";
import { clickableParentOfText, describeParent } from "../../../src/mobile/artefact/name-pick.js";
import { type Sample, completionSecond, rateAtEnd } from "../../../src/mobile/artefact/cpu-burn.js";
import { pidOf } from "../../../src/mobile/artefact/process-death.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { tapBox } from "../lane3/support.js";
import { ARTEFACT } from "./support.js";
import { tickDelta, threadTicks } from "./cpu.js";
import { type Note } from "./route.js";
import { runTimeline, startCaller } from "./timeline.js";

/**
 * One OPML open through "Open with" (P3-AF-REDOS-001). The fixture caller sends ACTION_VIEW with a content URI of the file
 * to QuickPreviewActivity. The CPU series is the DefaultDispatch thread's ticks since the start, sampled every second (the
 * thread that burns in the recorded runs). Completion: src/mobile/artefact/cpu-burn.ts. After the series, the preview is
 * left by its Close control (the proven label, read from the same-step dump) and the burn is measured for 20 s more.
 */

export const DISPATCH = "DefaultDispatch";
export const EACH_SECOND: readonly number[] = Array.from({ length: 60 }, (_, i) => i + 1);

export interface RedosRun {
  readonly completion: number | undefined;
  readonly rateEnd: number | undefined;
  readonly series: readonly Sample[];
  readonly names: readonly (readonly string[])[];
  readonly afterClose: { readonly tapped: boolean; readonly rates: readonly number[] };
}

/** The DefaultDispatch ticks of a checkpoint (its own delta since the start, as the timeline reports it). */
export function dispatchTicks(threads: readonly { readonly comm: string; readonly delta: number }[]): number {
  return threads.find((t) => t.comm === DISPATCH)?.delta ?? 0;
}

export async function runRedos(
  uri: string,
  dir: string,
  note: Note,
  checkpoints: readonly number[] = EACH_SECOND,
): Promise<RedosRun> {
  const start = await startCaller({ uri, mime: "text/x-opml", component: "preview" });
  const timeline = await runTimeline(dir, start, note, checkpoints);
  const series: Sample[] = [
    { seconds: 0, ticks: 0 },
    ...timeline.checkpoints.map((cp) => ({ seconds: cp.seconds, ticks: dispatchTicks(cp.cpuThreads) })),
  ];
  const completion = completionSecond(series);
  const rateEnd = rateAtEnd(series);
  note(
    `completion second ${String(completion)} (rule: under 5 ticks a second over 3 s); rate at the end ${String(rateEnd)} ticks a second`,
  );

  // leave the preview by its own Close control, then measure the burn for 20 s
  const xml = await browser.getPageSource();
  const close = clickableParentOfText(xml, "Close");
  note(`Close (exact text, then clickable parent): ${describeParent(close)}`);
  const pid = await pidOf(deviceSh, ARTEFACT);
  let tapped = false;
  const rates: number[] = [];
  if (close.kind === "one" && pid !== undefined) {
    const base = await threadTicks(pid);
    await tapBox(close.box, "Close", note);
    tapped = true;
    let elapsed = 0;
    for (const s of [5, 10, 20]) {
      await browser.pause((s - elapsed) * 1000);
      elapsed = s;
      const now = await threadTicks(pid);
      const delta = tickDelta(base, now);
      const dispatch = delta.threads.find((t) => t.comm === DISPATCH)?.delta ?? 0;
      rates.push(dispatch / s);
      note(
        `after Close, ${String(s)} s: DefaultDispatch ${String(dispatch)} ticks since the tap (${String(dispatch / s)} a second)`,
      );
    }
  }
  return {
    completion,
    rateEnd,
    series,
    names: timeline.checkpoints.map((cp) => cp.names),
    afterClose: { tapped, rates },
  };
}
