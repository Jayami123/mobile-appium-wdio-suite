// TEMPORARY discovery, removed before the PR is marked ready.
import { OPML_SIZES } from "../../../../src/fixtures/artefact-opml.js";
import { CaseRun } from "../../lane1/support.js";
import { discDir, installControl, noter, requireRoot, saveText } from "../support.js";
import { runTimeline, startCaller } from "../timeline.js";

/**
 * TEMPORARY discovery (P3-AF-REDOS-001, round 2, the 8 MiB cap run ONCE, on the same Open with route as d4). The file is
 * exactly at the mind-map cap (QuickPreviewActivity.kt:147-148: the working copy is made, then `require(length < 8 MiB)`),
 * so the expected result is a refusal after the copy. The timeline shows what the screen does and how long it takes.
 */

const caseId = "P3-AF-REDOS-CAP-DISC";

describe(`${caseId} discovery: the 8 MiB cap, once (records only)`, () => {
  const c = new CaseRun();

  before(async () => {
    await c.boot();
    await installControl(noter(discDir("disc-d6-install")));
    await requireRoot(noter(discDir("disc-d6-root")));
  });

  afterEach(async () => {
    await c.resetToHome(10_000, 10_000);
  });

  after(async () => {
    await c.leakCheck();
  });

  void it("d6 outline-no-close 8 MiB: Open with, one run, timeline recorded", async () => {
    const dir = discDir("disc-d6-outline-8m");
    const note = noter(dir);
    const uri = `content://com.p3probe.control.names/doc/opml-outline-no-close-${String(OPML_SIZES["8m"])}`;
    note(`target ${uri} (${String(OPML_SIZES["8m"])} bytes), mime text/x-opml`);
    const started = await startCaller({ uri, mime: "text/x-opml", component: "preview" });
    const timeline = await runTimeline(dir, started, note);
    saveText(dir, "timeline.json", JSON.stringify(timeline.checkpoints, null, 1));
  });
});
