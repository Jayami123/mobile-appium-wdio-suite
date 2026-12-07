import { strict as assert } from "node:assert";
import { buildPermsPdf } from "../../../src/fixtures/artefact-perms.js";
import { buildPdf } from "../../../src/fixtures/artefact-pdf.js";
import { sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { namedSkip } from "../../../src/oracles/verdicts.js";
import { CaseRun } from "../lane1/support.js";
import { copyArm } from "./copy-arm.js";
import { installControl, noter, runDirOf } from "./support.js";
import { LABEL_COPY_TEXT } from "./route.js";

/**
 * P3-AF-LEAK-002, copied PDF text and the Read Aloud notification outside the app (plan v2, section 5).
 *
 * (a) Copied text. The positive arm (the sentinel PDF, copy allowed) shows the "Copy text" row after a long press on the
 * sentinel word, and the fixture's clip reader sees the clip (length 14 for the sentinel). The control arm is the same route
 * on a PDF whose permissions clear the copy bit (src/fixtures/artefact-perms.ts): the app must show no "Copy text" row. A
 * clip with no IS_SENSITIVE extra is an OBSERVATION (P3-AF-FIND-003, hardening: the app does not mark the copied text
 * sensitive). It is recorded, not asserted as a failure.
 *
 * (b) Read Aloud on a locked phone: a documented environment gap. The image has no TTS engine (no tts or speech package,
 * tts_default_synth null, docs/evidence/p3-x-phase0.md sections b and d), so the notification cannot be observed here.
 */

const caseId = "P3-AF-LEAK-002";
const SENTINEL_TEXT = "P3SENTINEL9004";

describe(`${caseId} copied PDF text, with the copy-disallowed control`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);

  before(async () => {
    await c.boot();
    await installControl(noter(runDirOf("leak002-install")));
  });

  after(async () => {
    await c.leakCheck();
  });

  void it(`${caseId} (a) positive: the sentinel PDF shows "Copy text" and the clip reader sees the clip`, async () => {
    const dir = runDirOf("leak002-positive");
    const note = noter(dir);
    const result = await copyArm(
      c,
      sentinelName(prefix, "copy-allowed.pdf"),
      buildPdf(SENTINEL_TEXT),
      dir,
      "positive",
      note,
    );
    assert.equal(result.opened, true, "the sentinel PDF must open as a viewer");
    assert.equal(result.copyRow, true, `the "${LABEL_COPY_TEXT}" row must show for a copy-allowed PDF`);
    assert.ok(
      result.clipLines.some((l) => /clip length=14/.test(l)),
      "the clip reader must see the 14 characters of the sentinel word",
    );
    const sensitive = result.clipLines.some((l) => /clip sensitive=/.test(l));
    note(
      `OBSERVATION P3-AF-FIND-003 (hardening, not asserted): the clip carries IS_SENSITIVE: ${String(sensitive)}; clip lines ${JSON.stringify(result.clipLines)}`,
    );
  });

  void it(`${caseId} (a) control: a PDF with copy disallowed shows no "${LABEL_COPY_TEXT}" row`, async () => {
    const dir = runDirOf("leak002-control");
    const note = noter(dir);
    const result = await copyArm(
      c,
      sentinelName(prefix, "copy-disallowed.pdf"),
      buildPermsPdf(SENTINEL_TEXT),
      dir,
      "control",
      note,
    );
    assert.equal(result.opened, true, "the control PDF must open as a viewer (it has an empty user password)");
    assert.equal(
      result.menuShown,
      true,
      "the selection menu must appear, so that a missing row is a decision and not a miss",
    );
    assert.equal(result.copyRow, false, `the app must not offer "${LABEL_COPY_TEXT}" when the copy bit is cleared`);
    assert.deepEqual(result.clipLines, [], "no clip is read, because no copy happened");
  });

  void it(`${caseId} (b) Read Aloud notification on a locked phone (a documented namedSkip)`, function (this: Mocha.Context) {
    const skip = namedSkip(
      `${caseId} (b): the AOSP image has no TTS engine (no tts or speech package, tts_default_synth is null); the Read Aloud notification cannot be produced here. See docs/evidence/p3-x-phase0.md sections b and d.`,
    );
    console.log(`namedSkip: ${skip.reason}`);
    this.skip();
  });
});
