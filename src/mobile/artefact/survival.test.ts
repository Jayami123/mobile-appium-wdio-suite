import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { lmkdKillOf } from "./death.js";
import { DefectGone, expectDefect } from "./known-bug.js";
import { survivalFailure, type SurvivalInput } from "./survival.js";

const PKG = "com.chethan616.clearpdf";

/** The app's own lines from run 47579279909, `run/events-crash-docx-bomb-64MiB.txt` (artifact p3-af-l1-af-l1-file-big-47579279909). */
const OBSERVED_LOG = [
  "12-05 22:55:11.756   507  2234 I am_low_memory: 15",
  "12-05 22:55:12.009   131   131 I killinfo: [2963,10141,0,0,3103396,3,93308,184552,2072,1292,3460,10528,3012396,2389804,1414244,2007620,160432,12324,51948,75664,15588,39800,0,0,0,516,12,32,0,535484,0,0,0,14.840000,8.570000,3.310000,0.000000,22.900000]",
  `12-05 22:55:12.390   507  3086 I am_proc_died: [0,2963,${PKG},0,2]`,
].join("\n");

const survived: SurvivalInput = {
  outcomeDied: false,
  alive: true,
  log: "I ActivityManager: nothing of note",
  appPackage: PKG,
  pids: [2963],
};
const log = (): void => undefined;

void describe("survivalFailure", () => {
  void it("reports a reason for each way the bug shows", () => {
    assert.match(survivalFailure({ ...survived, outcomeDied: true }) ?? "", /died while the file was opening/);
    assert.match(survivalFailure({ ...survived, alive: false }) ?? "", /not alive/);
    assert.match(survivalFailure({ ...survived, log: OBSERVED_LOG.split("\n")[1] ?? "" }) ?? "", /lmkd killed the app/);
    assert.match(survivalFailure({ ...survived, log: OBSERVED_LOG.split("\n")[2] ?? "" }) ?? "", /process death/);
  });

  void it("reports nothing when the process is alive and the log is clean, and ignores another process's kill", () => {
    assert.equal(survivalFailure(survived), undefined);
    assert.equal(survivalFailure({ ...survived, log: OBSERVED_LOG.split("\n")[1] ?? "", pids: [1111] }), undefined);
    assert.equal(lmkdKillOf(OBSERVED_LOG, [2963]), true);
    assert.equal(lmkdKillOf(OBSERVED_LOG, [296]), false);
    assert.equal(lmkdKillOf(OBSERVED_LOG, [0, -1, Number.NaN]), false);
  });
});

/** The inversion the owner required: the known-bug test passes when the bug IS observed and fails when it is NOT. */
void describe("the P3-AF-BUG-001 known-bug test (expectDefect around survivalFailure)", () => {
  const labelled = (input: SurvivalInput) => (): Promise<void> => {
    const reason = survivalFailure(input);
    return reason === undefined ? Promise.resolve() : Promise.reject(new Error(reason));
  };

  void it("passes when the process died and lmkd killed it (the bug is observed)", async () => {
    await expectDefect(
      "P3-AF-BUG-001",
      "runs 47578704451, 47579279909",
      labelled({ ...survived, outcomeDied: true, alive: false, log: OBSERVED_LOG }),
      log,
    );
  });

  void it("FAILS with DefectGone when the process is alive and there is no lmkd kill (the bug is not observed)", async () => {
    await assert.rejects(
      expectDefect("P3-AF-BUG-001", "runs 47578704451, 47579279909", labelled(survived), log),
      (error: unknown) => error instanceof DefectGone && /P3-AF-BUG-001 no longer reproduces/.test(error.message),
    );
  });

  void it("also passes on an lmkd kill alone, with the process already restarted", async () => {
    await expectDefect(
      "P3-AF-BUG-001",
      "runs 47578704451, 47579279909",
      labelled({ ...survived, log: OBSERVED_LOG }),
      log,
    );
  });
});
