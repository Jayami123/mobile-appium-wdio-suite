import { strict as assert } from "node:assert";
import { OPML_SIZES } from "../../../src/fixtures/artefact-opml.js";
import { rateAtEnd } from "../../../src/mobile/artefact/cpu-burn.js";
import { CaseRun } from "../lane1/support.js";
import { installControl, noter, runDirOf } from "./support.js";
import { runRedos } from "./redos-run.js";

/**
 * P3-AF-REDOS-001, controls (job p3-af-l4-redos-control).
 *
 *  - Control, the well-formed OPML of the same sizes (provider key opmlok-<bytes>): the app must ACCEPT it (the screen
 *    changes from the preview's own names to the map's) and the open must complete within 10 s. This is what shows that
 *    a quick open is possible, so the hostile burn is not the cost of OPML in general.
 *  - Guard, the 8 MiB outline file at the mind-map cap (QuickPreviewActivity.kt:148): the app refuses it at once with the
 *    refusal screen ("This file isn't a mind map outline (OPML)."), and the burn stays under 5 ticks a second at the end
 *    of 12 s. This row is a plain guard: it holds.
 *
 * Round 3 (CI run 47756981846): the first control (of the round 2 generator) was refused as not a mind map, because its
 * key was parsed with the wrong offset (an empty file). The key is fixed in fixture-app/src/com/p3fixture/HostileNameProvider.java.
 * The control row's first run is the first run of the corrected control: no observation yet.
 */

const caseId = "P3-AF-REDOS-001";
const LIMIT_S = 10;
const BASE_NAMES = ["Quick Preview", "Close"];
const REFUSAL_TEXT = "isn't a mind map outline";

describe(`${caseId} controls: a well-formed OPML is accepted; the 8 MiB cap refuses without a burn`, () => {
  const c = new CaseRun();

  before(async () => {
    await c.boot();
    await installControl(noter(runDirOf("redos-control-install")));
  });

  afterEach(async () => {
    await c.resetToHome(10_000, 10_000);
  });

  after(async () => {
    await c.leakCheck();
  });

  for (const [label, bytes] of [
    ["256k", OPML_SIZES["256k"]],
    ["512k", OPML_SIZES["512k"]],
    ["1m", OPML_SIZES["1m"]],
  ] as const) {
    void it(`${caseId} control well-formed ${label}: accepted (the map shows) and completed within ${String(LIMIT_S)} s`, async () => {
      const dir = runDirOf(`redos-control-${label}`);
      const note = noter(dir);
      const uri = `content://com.p3probe.control.names/doc/opmlok-${String(bytes)}`;
      note(`control target ${uri} (${String(bytes)} bytes, well-formed)`);
      const r = await runRedos(uri, dir, note);
      // accepted = the names changed from the preview's own names AND no refusal text is on screen at any checkpoint
      // (the refusal screen also changes the names; a refused file must not pass as accepted)
      const refusedSeen = r.names.some((names) => names.some((n) => /won't open|isn't a mind map outline/.test(n)));
      const accepted =
        !refusedSeen &&
        r.names.some(
          (names) => names.length > 0 && JSON.stringify([...names].sort()) !== JSON.stringify([...BASE_NAMES].sort()),
        );
      assert.ok(accepted, "the app must show the mind map, not the preview's own names only, or the refusal screen");
      assert.ok(
        r.completion !== undefined && r.completion <= LIMIT_S,
        `the control must complete within ${String(LIMIT_S)} s; completion second ${String(r.completion)}`,
      );
    });
  }

  void it(`${caseId} guard 8 MiB: refused at once with the refusal screen, and no burn at the end of 12 s`, async () => {
    const dir = runDirOf("redos-cap-8m");
    const note = noter(dir);
    const uri = `content://com.p3probe.control.names/doc/opml-outline-no-close-${String(OPML_SIZES["8m"])}`;
    note(`guard target ${uri} (${String(OPML_SIZES["8m"])} bytes)`);
    const r = await runRedos(
      uri,
      dir,
      note,
      Array.from({ length: 12 }, (_, i) => i + 1),
    );
    const refused = r.names.slice(0, 6).some((names) => names.some((n) => n.includes(REFUSAL_TEXT)));
    assert.ok(refused, `the refusal screen must show within 5 s (${REFUSAL_TEXT})`);
    assert.ok(
      (rateAtEnd(r.series) ?? Infinity) < 5,
      `no burn at the end of 12 s (rate ${String(rateAtEnd(r.series))} ticks a second)`,
    );
  });
});
