// TEMPORARY discovery, removed before the PR is marked ready.
import { OPML_SIZES } from "../../../../src/fixtures/artefact-opml.js";
import { CaseRun } from "../../lane1/support.js";
import { discDir, installControl, noter, requireRoot, saveText } from "../support.js";
import { runTimeline, startCaller } from "../timeline.js";

/**
 * TEMPORARY discovery (P3-AF-REDOS-001, round 2): the OPML mind map through the "Open with" route, not the picker (the
 * picker does not list .opml). The fixture caller sends ACTION_VIEW with the content URI of a generated OPML (provider key
 * opml-<variant>-<bytes>, mime text/x-opml) to QuickPreviewActivity. One extra run sends the same 256 KiB file to
 * MainActivity, to record which activity takes it. Timelines are in timeline.ts. The 8 MiB run is in its own spec.
 */

const caseId = "P3-AF-REDOS-DISC";
const SIZES: readonly { readonly label: string; readonly bytes: number }[] = [
  { label: "256k", bytes: OPML_SIZES["256k"] },
  { label: "512k", bytes: OPML_SIZES["512k"] },
  { label: "1m", bytes: OPML_SIZES["1m"] },
];
const VARIANTS = ["outline-no-close", "title-no-close"] as const;

describe(`${caseId} discovery: OPML mind map timing, Open with (records only)`, () => {
  const c = new CaseRun();

  before(async () => {
    await c.boot();
    await installControl(noter(discDir("disc-d4-install")));
    await requireRoot(noter(discDir("disc-d4-root")));
  });

  afterEach(async () => {
    await c.resetToHome(10_000, 10_000);
  });

  after(async () => {
    await c.leakCheck();
  });

  for (const variant of VARIANTS) {
    for (const size of SIZES) {
      void it(`d4 ${variant} ${size.label}: Open with, timeline recorded`, async () => {
        const step = `disc-d4-${variant}-${size.label}`;
        const dir = discDir(step);
        const note = noter(dir);
        const uri = `content://com.p3probe.control.names/doc/opml-${variant}-${String(size.bytes)}`;
        note(`target ${uri} (${String(size.bytes)} bytes), mime text/x-opml, component preview`);
        const started = await startCaller({ uri, mime: "text/x-opml", component: "preview" });
        const timeline = await runTimeline(dir, started, note);
        saveText(dir, "timeline.json", JSON.stringify(timeline.checkpoints, null, 1));
      });
    }
  }

  // the control: a well-formed OPML of the same sizes, which must show the mind map (the app parses OPML at all)
  for (const size of SIZES) {
    void it(`d4 control well-formed ${size.label}: Open with, timeline and cpu recorded`, async () => {
      const step = `disc-d4-control-wellformed-${size.label}`;
      const dir = discDir(step);
      const note = noter(dir);
      const uri = `content://com.p3probe.control.names/doc/opmlok-${String(size.bytes)}`;
      note(`control target ${uri} (${String(size.bytes)} bytes, well-formed), mime text/x-opml`);
      const started = await startCaller({ uri, mime: "text/x-opml", component: "preview" });
      const timeline = await runTimeline(dir, started, note);
      saveText(dir, "timeline.json", JSON.stringify(timeline.checkpoints, null, 1));
    });
  }

  void it("d4 route check: the same 256 KiB outline file sent to MainActivity (which activity takes it)", async () => {
    await c.resetToHome(10_000, 10_000);
    const step = "disc-d4-main-256k";
    const dir = discDir(step);
    const note = noter(dir);
    const uri = `content://com.p3probe.control.names/doc/opml-outline-no-close-${String(OPML_SIZES["256k"])}`;
    note("target via MainActivity (Open with entry point); the START lines name the activity that took it");
    const started = await startCaller({ uri, mime: "text/x-opml", component: "main" });
    await runTimeline(dir, started, note, [1, 5, 10]);
  });
});
