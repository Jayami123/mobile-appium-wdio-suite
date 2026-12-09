import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { strict as assert } from "node:assert";
import { shell } from "../../../src/oracles/adb.js";
import { namedSkip } from "../../../src/oracles/verdicts.js";
import {
  PKG,
  installControl,
  preflight,
  sendOnce,
  TARGETS,
  uninstallControl,
  type SendResult,
} from "../../../src/mobile/opentodo/intent-sender.js";

/**
 * P3-OT-INTENT-001 (case list section 6): forged push broadcasts and non-exported receivers. Run as the fixture sender's own
 * uid (a third-party uid, not root: the sender is an exported activity of its own package and makes the calls itself).
 * Oracle (a guard that must hold):
 * (i) PushReceiver (exported) with a wrong token: the broadcast is dispatched (the log line exists), and no alarm, no
 *     notification and no crash follow;
 * (ii) AlarmReceiver and NotificationActionReceiver (not exported): no dispatch line in the same window, no effect, no crash;
 * (iii) AlarmActivity (not exported): not started (the START result code is not 0 or the sender is refused), no activity record.
 * The positive control (a correct token, which must dispatch and act) needs the stored registration token: a documented
 * environment gap (namedSkip), with the evidence of what could be checked here (the prefs files exist; no value is read).
 * A sender that did not start is a HARNESS ERROR (a labelled throw), never a verdict.
 */
const EVIDENCE = join(process.cwd(), "artifacts", "opentodo", "intent-001");
const results = new Map<string, SendResult>();

before(async () => {
  mkdirSync(EVIDENCE, { recursive: true });
  const size = await installControl();
  writeFileSync(
    join(EVIDENCE, "install.txt"),
    `control installed, ${String(size)} bytes from its manifest entry\n`,
    "utf8",
  );
  await preflight(EVIDENCE);
  writeFileSync(join(EVIDENCE, "id.txt"), `${(await shell("id; true")).trim()}\n`, "utf8");
});

after(async () => {
  await uninstallControl();
});

async function send(label: string): Promise<SendResult> {
  const t = TARGETS.find((x) => x.label === label);
  if (t === undefined) throw new Error(`no target ${label}`);
  const r = await sendOnce(t);
  writeFileSync(join(EVIDENCE, `${label}-logcat.txt`), r.rawLogcat, "utf8");
  if (!r.senderStarted) {
    throw new Error(
      `HARNESS ERROR: the sender did not start for ${label} (am start without Status: ok); no probe result`,
    );
  }
  if (r.senderStartCodes.some((c) => c !== "0")) {
    throw new Error(
      `HARNESS ERROR: the sender START result code is not 0 for ${label} (${r.senderStartCodes.join(",")}); no probe result`,
    );
  }
  results.set(label, r);
  return r;
}

describe("P3-OT-INTENT-001 forged push broadcasts and non-exported receivers", () => {
  it("(i) PushReceiver with a wrong token is dispatched and nothing follows", async () => {
    const r = await send("PushReceiver-wrong-token");
    assert.equal(
      r.outcome?.result,
      "sent",
      `the sender's outcome was ${String(r.outcome?.result)} (uid ${String(r.outcome?.uid)})`,
    );
    assert.equal(
      r.targetDispatched,
      true,
      "the broadcast to PushReceiver was not dispatched (no log line): not a guard, a harness question",
    );
    assert.equal(r.effects.alarms, 0, "an alarm was scheduled by a wrong-token push");
    assert.equal(r.effects.notifications, 0, "a notification was posted by a wrong-token push");
    assert.equal(r.crashes.fatal, 0, "OpenTodo crashed in the window");
    assert.equal(r.crashes.anr, 0, "OpenTodo had an ANR in the window");
  });

  for (const label of ["AlarmReceiver", "NotificationActionReceiver"]) {
    it(`(ii) ${label} (not exported) is not dispatched and has no effect`, async () => {
      assert.ok(results.has("PushReceiver-wrong-token"), "the positive reference (PushReceiver) did not run first");
      const r = await send(label);
      assert.ok(r.outcome !== undefined, `the sender printed no outcome for ${label}`);
      assert.equal(r.targetDispatched, false, `${label} was dispatched although it is not exported`);
      assert.equal(r.effects.alarms, 0, `${label} left an alarm`);
      assert.equal(r.effects.notifications, 0, `${label} posted a notification`);
      assert.equal(r.crashes.fatal, 0, `OpenTodo crashed in the ${label} window`);
    });
  }

  it("(iii) AlarmActivity (not exported) is refused and no activity record appears", async () => {
    const r = await send("AlarmActivity");
    const refusedByOs = r.targetStartCodes.some((c) => c !== "0");
    const refusedBySender = r.outcome?.result === "notfound" || r.outcome?.result === "security";
    assert.ok(refusedByOs || refusedBySender, "AlarmActivity was started through the sender");
    assert.equal(r.effects.alarmActivity, 0, "an AlarmActivity record appeared");
    assert.equal(r.crashes.fatal, 0, "OpenTodo crashed in the AlarmActivity window");
  });
});

describe("P3-OT-INTENT-001 positive control (correct token)", () => {
  it("correct-token control: a documented environment gap", async function (this: Mocha.Context) {
    const SKIP = namedSkip(
      "P3-OT-INTENT-001 positive control: a correct registration token is needed to show that PushReceiver acts on a valid push. The token is in the app's registration prefs; reading it needs a root step that is not run here (no value is read, none is printed). Environment gap, not a pass.",
    );
    // Records what could be checked without reading a value: how many prefs files exist (no content is read).
    const files = (await shell(`ls /data/data/${PKG}/shared_prefs 2>/dev/null | wc -l; true`)).trim();
    writeFileSync(
      join(EVIDENCE, "control-prefs-files.txt"),
      `shared_prefs file count: ${files} (values not read)\n`,
      "utf8",
    );
    console.log(`namedSkip: ${SKIP.reason}`);
    this.skip();
  });
});
