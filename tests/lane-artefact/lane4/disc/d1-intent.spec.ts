// TEMPORARY discovery, removed before the PR is marked ready.
import { browser } from "@wdio/globals";
import { buildPdf } from "../../../../src/fixtures/artefact-pdf.js";
import { resumedActivity } from "../../../../src/mobile/artefact/activity-stack.js";
import { adb, clearLogcat, shell } from "../../../../src/oracles/adb.js";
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
 * TEMPORARY discovery (P3-AF-INTENT-001, round 1): caller-chosen paths and names on Artefact's exported preview activity.
 * Order matters. (1) Root is already on from the harness (prepare.ts runs `ensureRoot` for the artefact lane), so the files
 * are planted and listed first. (2) The four fixture-caller sends run; the caller is its own uid, so root does not change
 * what it sends. (3) A listing. (4) `adb unroot`, then the shell `am` sends run as uid 2000. No root `am` is used. No
 * listing is taken after the unroot: this spec cannot re-root, because src/mobile/prepare.test.ts keeps the root helper
 * to three files. Each probe records the logcat slice, the resumed activity, the pid, the page source and a screenshot.
 */

const caseId = "P3-AF-INTENT-DISC";
const DOTDOT_URI = "content://com.p3probe.control.names/doc/dotdot";
const LONG_URI = "content://com.p3probe.control.names/doc/long";
const PAUSE_MS = 6_000;

interface Probe {
  readonly slug: string;
  readonly sender: "caller" | "shell";
  readonly mode: "view" | "send";
  readonly uri: string;
}

const PROBES: readonly Probe[] = [
  { slug: "a-inside-caller", sender: "caller", mode: "view", uri: `file://${FILES}/p3-probe-inside.pdf` },
  { slug: "b-dotdot-caller", sender: "caller", mode: "view", uri: `file://${FILES}/../cache/p3-probe-outside.pdf` },
  { slug: "c-dotdot-view", sender: "caller", mode: "view", uri: DOTDOT_URI },
  { slug: "c-long-view", sender: "caller", mode: "view", uri: LONG_URI },
  { slug: "c-long-send", sender: "caller", mode: "send", uri: LONG_URI },
  { slug: "a-inside-shell", sender: "shell", mode: "view", uri: `file://${FILES}/p3-probe-inside.pdf` },
  { slug: "b-dotdot-shell", sender: "shell", mode: "view", uri: `file://${FILES}/../cache/p3-probe-outside.pdf` },
];

/** The shell command that sends one probe. */
function launchCommand(probe: Probe): string {
  if (probe.sender === "caller") {
    return `am start -n ${CONTROL}/com.p3fixture.CallerActivity --es mode ${probe.mode} --es uri ${shq(probe.uri)}`;
  }
  return `am start -a android.intent.action.VIEW -t application/pdf -d ${shq(probe.uri)} -n ${PREVIEW_COMPONENT}`;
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

  void it("d1 intent: plant as root, send from the caller, unroot, then the shell sends", async () => {
    const dir = discDir("disc-d1-intent");
    const note = noter(dir);
    await requireRoot(note);
    await plantAsRoot(note, `${FILES}/p3-probe-inside.pdf`, buildPdf("INSIDE"));
    await plantAsRoot(note, `${CACHE}/p3-probe-outside.pdf`, buildPdf("OUTSIDE"));
    saveText(dir, "listing-before.txt", await listing());
    note(`caller uid (pm): ${await uidLine(CONTROL)}`);
    note(`artefact uid (pm): ${await uidLine(ARTEFACT)}`);

    const callers = PROBES.filter((p) => p.sender === "caller");
    const shells = PROBES.filter((p) => p.sender === "shell");
    const runProbes = async (list: readonly Probe[]): Promise<void> => {
      for (const probe of list) {
        const step = discDir(`disc-d1-${probe.slug}`);
        const stepNote = noter(step);
        stepNote(
          `probe ${probe.slug}: sender ${probe.sender}, mode ${probe.mode}, uri scheme ${probe.uri.split(":")[0] ?? ""}`,
        );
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
      }
    };

    await runProbes(callers);
    saveText(dir, "listing-after-callers.txt", await listing());
    await adb(["unroot"]);
    note(`shell id after unroot: ${await shell("id")}`);
    await runProbes(shells);
    note("done: no listing after the shell sends (root is removed by then)");
  });
});
