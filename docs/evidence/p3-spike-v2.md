# P3 spike v2: live emulator probe for OpenTodo, Artefact and Element X

Status: **E9 stop.** Both OpenTodo and Element X fail their lane gates. Part C (the smokes, the page objects and the CI split) has not started. The repo text is unchanged.

## Runs

| Run id      | Head    | Lanes      | Lane-runs | Outcome                                                                                            |
| ----------- | ------- | ---------- | --------- | -------------------------------------------------------------------------------------------------- |
| 47049995751 | 245651f | OT, AF, EX | 3         | Probe bugs found (signer regex, sign-in tap, verdicts).                                            |
| 47050922498 | ab91f73 | OT, AF, EX | 3         | AF ran by mistake (not in the plan). OT SP-1 still FAIL. EX SP-10 read a system dialog as the app. |
| 47174411635 | aae370f | EX         | 1         | EX SP-10 FAIL: the app is in front, but the provider screen does not advance.                      |

Budget used: OT 2 of 2, AF 2 of 1, EX 3 of 2. Total 7 of 5.

**Declared overrun.** The EX third run went past the lane budget. The owner approved it as a known-root-cause fix for SP-10 (rule 20). Run 2 showed that SP-10 had read a system permission dialog as the app. The fix (dialog dismissal and an app-in-front check) was made in a4aa227. Run 2 also ran AF by mistake, which is the reason for the second overrun on AF. Both are recorded in `probe/NOTES.md`.

## Per-check evidence

Artifacts: `p3-probe-<lane>-<run id>/p3-probe/<lane>/results.json` in the run's artifact. Files are not copied into this repo.

### OpenTodo (dropped)

- **SP-1 FAIL, cause inconclusive.** Install `Success`. The signer digest `ff2eacdf7e79712e44fdd9d2e3110891e712c170ea516bd3fbbecc291072befa` matches the documented signer (`docs/android-app.md`, one digest). `am start -W` printed "Activity not started, intent has been delivered to currently running top-most instance". The 15-second dump lists only `com.android.launcher3` (22 nodes) and `com.android.quicksearchbox` (4 nodes). No logcat was captured. The candidate causes (wrong window, dump too early, web-view shell reporting another package) cannot be separated from this evidence.
  - Consequence: SP-1 is FAIL. The drop rule applies, and the OpenTodo lane is dropped.
- **SP-2, SP-3: NOT_REACHED** (blocked by SP-1).
- **SP-4: INFO**, finding unknown (blocked by the launch failure before the cookie and app-token counts could be read in the app's context).

### Artefact (not dropped, no further run)

- **SP-6 PARTIAL.** 0 crash or ANR actions. 5 intents refused: "This one won't open" with `open failed: EACCES (Permission denied)` on the sdcard sample files. The first run marked this PASS; run 2 corrected it.
- **SP-7 PASS.** 4 of 4 screens stable across 3 passes.
- **SP-8 INFO.** The editor is not reached from the viewer.
- **SP-9 INFO.** Fingerprint enrolment is not scripted.
- Run 2 was an unplanned run: AF is allowed one run in the plan. Its results are kept as they are.

### Element X

- **SP-12 PASS.** The APK size and SHA-256 match the pin. Install `Success`. Element X `v26.11.1`.
- **SP-10 FAIL** (run 3). The keyboard's contacts dialog was dismissed. `appInFront` is true. The screen is still "Enter your account provider", with `http://10.0.2.2:8008` in the field and "Continue" showing. The Continue tap did not advance the flow, and no error text appeared. Cause not established.
  - Run 1 marked SP-10 PASS and run 2 marked it PASS again. Both are **INVALID**. Those screens were the keyboard's contacts dialog, not Element X.
- **SP-11 NOT_REACHED** (blocked by SP-10).
- **SP-13a, SP-13b-direct: NOT_REACHED** (blocked by SP-11).
- **SP-14 PARTIAL.** No link opened the app (`opensInApp` false for all three). The screenshots show the same screen. The run 1 PASS was changed to PARTIAL.

## Decision table

| SP            | Run 1            | Run 2                     | Run 3       | Final       | Consequence                    |
| ------------- | ---------------- | ------------------------- | ----------- | ----------- | ------------------------------ |
| SP-1          | FAIL (probe bug) | FAIL (cause inconclusive) | not run     | FAIL        | OpenTodo lane dropped.         |
| SP-2          | NOT_REACHED      | NOT_REACHED               | not run     | NOT_REACHED | Blocked by SP-1.               |
| SP-3          | NOT_REACHED      | NOT_REACHED               | not run     | NOT_REACHED | Blocked by SP-1.               |
| SP-4          | INFO             | INFO                      | not run     | INFO        | Cannot be read in app context. |
| SP-6          | PASS (wrong)     | PARTIAL                   | not run     | PARTIAL     | AF is kept.                    |
| SP-7          | PASS             | PASS                      | not run     | PASS        | AF is kept.                    |
| SP-8          | INFO             | INFO                      | not run     | INFO        | AF is kept.                    |
| SP-9          | INFO             | INFO                      | not run     | INFO        | AF is kept.                    |
| SP-10         | PASS (INVALID)   | PASS (INVALID)            | FAIL        | FAIL        | EX gate failed.                |
| SP-11         | FAIL             | FAIL                      | NOT_REACHED | NOT_REACHED | Blocked by SP-10.              |
| SP-12         | PASS             | PASS                      | PASS        | PASS        | EX pin verified.               |
| SP-13a        | NOT_REACHED      | NOT_REACHED               | NOT_REACHED | NOT_REACHED | Blocked by SP-11.              |
| SP-13b-direct | NOT_REACHED      | NOT_REACHED               | NOT_REACHED | NOT_REACHED | Blocked by SP-11.              |
| SP-14         | PASS (wrong)     | PARTIAL                   | PARTIAL     | PARTIAL     | EX link handling unproven.     |

## Outcome

- **E9 applies.** OpenTodo fails SP-1 and is dropped. Element X fails SP-10. Both gates fail, so the rule says stop and report. Nothing is invented as a replacement.
- Element X and OpenTodo are not proven for P3. Artefact is the only lane with usable evidence (SP-7 PASS, SP-6 PARTIAL).

## Deferred and not done

- Part C: page objects, smokes, CI job split, helper cleanup, trunk PR body. Not started.
- Artifact copies to `docs/evidence/p3-spike-v2/`: not done. The artifact names above stay valid for 14 days.
- Known issue: **actionlint** has not run. Its download was denied. It will run in CI on PR #8.
- Not verified: the Element X post-login screen, the link handling, and the OpenTodo launch path.
