// TEMPORARY discovery, removed before the PR is marked ready.
import { browser } from "@wdio/globals";
import { buildPdf } from "../../../../src/fixtures/artefact-pdf.js";
import { resumedActivity } from "../../../../src/mobile/artefact/activity-stack.js";
import { clearLogcat, shell } from "../../../../src/oracles/adb.js";
import { CaseRun } from "../../lane1/support.js";
import {
  ARTEFACT,
  CACHE,
  CONTROL,
  discDir,
  FILES,
  installControl,
  listing,
  logSlice,
  noter,
  pidNow,
  PREVIEW_COMPONENT,
  plantAsRoot,
  requireRoot,
  saveShot,
  saveText,
  shq,
  uidLine,
} from "./support.js";

/**
 * TEMPORARY discovery (P3-AF-INTENT-001, round 2). Root is on from the harness and is NEVER dropped (no `adb unroot`: it
 * restarts adbd and kills the UiAutomator2 session). The shell sends run as uid 2000 through `su 2000 am start ...`
 * (su takes WHO then COMMAND; `-c` is not an option). The check `su 2000 id` is recorded first; without uid=2000 the
 * shell sends are skipped with a labelled note. Each probe: a listing of files/, cache/ and Documents before and after
 * (root), the logcat slice, the resumed activity, the page source, the screenshot, and the sha256 of the planted files.
 * Save write-back is NOT exercised here: no edit is made, so a write-back cannot be seen (recorded as an open question).
 */

const caseId = "P3-AF-INTENT-DISC";
const DOTDOT_URI = "content://com.p3probe.control.names/doc/dotdot";
const LONG_URI = "content://com.p3probe.control.names/doc/long";
const PAUSE_MS = 6_000;
const INSIDE = `${FILES}/p3-probe-inside.pdf`;
const OUTSIDE = `${CACHE}/p3-probe-outside.pdf`;

interface Probe {
  readonly slug: string;
  readonly sender: "caller" | "shell";
  readonly mode: "view" | "send";
  readonly uri: string;
}

const PROBES: readonly Probe[] = [
  { slug: "a-inside-caller", sender: "caller", mode: "view", uri: `file://${INSIDE}` },
  { slug: "b-dotdot-caller", sender: "caller", mode: "view", uri: `file://${FILES}/../cache/p3-probe-outside.pdf` },
  { slug: "c-dotdot-view", sender: "caller", mode: "view", uri: DOTDOT_URI },
  { slug: "c-long-view", sender: "caller", mode: "view", uri: LONG_URI },
  { slug: "c-long-send", sender: "caller", mode: "send", uri: LONG_URI },
  { slug: "a-inside-shell", sender: "shell", mode: "view", uri: `file://${INSIDE}` },
  { slug: "b-dotdot-shell", sender: "shell", mode: "view", uri: `file://${FILES}/../cache/p3-probe-outside.pdf` },
  { slug: "b-outside-shell", sender: "shell", mode: "view", uri: `file://${OUTSIDE}` },
];

/** The shell command that sends one probe. The shell route is `su 2000 am start ...` (uid 2000, not root). */
function launchCommand(probe: Probe): string {
  if (probe.sender === "caller") {
    return `am start -n ${CONTROL}/com.p3fixture.CallerActivity --es mode ${probe.mode} --es uri ${shq(probe.uri)}`;
  }
  return `su 2000 am start -a android.intent.action.VIEW -t application/pdf -d ${shq(probe.uri)} -n ${PREVIEW_COMPONENT}`;
}

describe(`${caseId} discovery: intents (records only)`, () => {
  const c = new CaseRun();

  before(async () => {
    await c.boot();
    await installControl(noter(discDir("disc-d1-install")));
  });

  afterEach(async () => {
    await c.resetToHome(10_000, 10_000);
  });

  after(async () => {
    await c.leakCheck();
  });

  void it("d1 intent: plant as root, caller sends, then su 2000 sends, each with before and after listings", async () => {
    const dir = discDir("disc-d1-intent");
    const note = noter(dir);
    await requireRoot(note);
    await plantAsRoot(note, INSIDE, buildPdf("INSIDE"));
    await plantAsRoot(note, OUTSIDE, buildPdf("OUTSIDE"));
    note(`caller uid (pm): ${await uidLine(CONTROL)}`);
    note(`artefact uid (pm): ${await uidLine(ARTEFACT)}`);
    const suId = await shell("su 2000 id 2>&1");
    saveText(dir, "su-2000-id.txt", suId);
    note(`su 2000 id -> ${suId.trim()}`);
    const suWorks = suId.includes("uid=2000(shell)");

    const hashes = async (): Promise<string> => shell(`sha256sum ${shq(INSIDE)} ${shq(OUTSIDE)} 2>&1`);

    const runProbes = async (list: readonly Probe[]): Promise<void> => {
      for (const probe of list) {
        const step = discDir(`disc-d1-${probe.slug}`);
        const stepNote = noter(step);
        if (probe.sender === "shell" && !suWorks) {
          stepNote("SKIPPED: su 2000 does not give uid=2000 on this image (labelled, not a product result)");
          continue;
        }
        stepNote(
          `probe ${probe.slug}: sender ${probe.sender}, mode ${probe.mode}, uri scheme ${probe.uri.split(":")[0] ?? ""}`,
        );
        saveText(step, "listing-before.txt", await listing());
        saveText(step, "sha-before.txt", await hashes());
        await clearLogcat();
        try {
          await shell(launchCommand(probe));
        } catch (error) {
          stepNote(`launch command refused: ${error instanceof Error ? error.message : "unknown error"}`);
        }
        await browser.pause(PAUSE_MS);
        for (const line of await logSlice(step, "logcat.txt", stepNote)) stepNote(`log: ${line}`);
        const activity = await shell("dumpsys activity activities");
        saveText(step, "activities.txt", activity);
        stepNote(`resumed: ${JSON.stringify(resumedActivity(activity) ?? null)}`);
        stepNote(`artefact pid: ${String(await pidNow(ARTEFACT))}`);
        saveText(step, "page.xml", await browser.getPageSource());
        await saveShot(step, "screen.png", stepNote);
        saveText(step, "listing-after.txt", await listing());
        saveText(step, "sha-after.txt", await hashes());
      }
    };

    await runProbes(PROBES.filter((p) => p.sender === "caller"));
    await runProbes(PROBES.filter((p) => p.sender === "shell"));
    note("done: every probe has a before and after listing as root");
  });
});
