# Probe notes (never merged)

Push 1 (this push): lanes ot, af, ex from `probe/lanes.json`, which is 3 of 5 lane-runs (OT 1 of 2, AF 1 of 1, EX 1 of 2).
Why: plan v2 section 2.B4 sets push 1 as the first look at all three lanes. The push is a real commit, not an empty one.

## Push 2: probe fixes after run 47049995751 (diagnostic, not a verdict)

Run 1 verdicts that were wrong or overstated, and the fix:

- OT SP-1: the signer regex required "Signer #1 certificate", but apksigner prints "V2 Signer: certificate SHA-256 digest:". The digest did match the documented signer ff2eacdf. Regex fixed; the launch output (am start, resumed activity) is now recorded so the launch failure can be read from facts.
- EX SP-10: the "Sign in manually" TextView is clickable="false" inside a clickable parent. The old matcher required clickable, so the probe never tapped and the welcome screen counted as a pass. Matching is by text now, and the pass rule also requires the welcome screen to be gone.
- EX SP-14: no link resolved to the app (opensInApp false for all three), and the screenshots show the same home screen. Verdict is PARTIAL unless every link opens in the app.
- AF SP-6: the app showed "This one won't open" (EACCES on sdcard) for the intents. These are now counted as refused, so the verdict is PARTIAL, not PASS.

Lane budget (corrected): push 1 = OT, AF, EX (3 lane-runs). Push 2 = OT, AF, EX (3 more). Per lane: OT 2 of 2, AF 2 of 1, EX 2 of 2. Run 2 included AF by mistake (see the review below).

## Run 2 review (47050922498, head ab91f73)

**AF ran in run 2 by mistake.** The workflow ran all three lanes; the plan allows AF one run only. AF's run 2 results are kept as they are (SP-6 PARTIAL, SP-7 PASS, SP-8 INFO, SP-9 INFO). The lane filter now skips AF (`probe/lanes.json` af: false).

**OT SP-1 root cause: not established.** Evidence line: `am start -W` printed "Warning: Activity not started, intent has been delivered to currently running top-most instance" with LaunchState UNKNOWN, while the 15-second dump lists only com.android.launcher3 (22 nodes) and com.android.quicksearchbox (4 nodes). The data directory exists (sp5-data-dir: /data/data/app.opentodo, 06:35). No logcat was captured in the artifact, the Appium log has no app lines, and `dumpsys ... mResumedActivity` returned nothing. These do not separate the three candidates (wrong window, dump too early, web-view shell reporting another package), so the cause is inconclusive. SP-1 stays FAIL (cause inconclusive). Its drop rule applies: the OpenTodo lane is dropped and is not run again.

**EX SP-10 from run 2: INVALID, not PASS.** The dump after login shows the Android keyboard's contacts-permission dialog ("Allow Android Keyboard (AOSP) to access your contacts?", ALLOW, DON'T ALLOW), not Element X. The old pass rule only rejected known login and welcome screens, so it passed on a system dialog. Fix in this commit: a bounded `dismissSystemDialogs` step (up to three taps on DON'T ALLOW, each with a fresh dump) runs before the sign-in flow, before SP-10's post-login read, and before SP-11 and SP-14. SP-10 passes only if `appInFront` (a node of Element X's package is in the dump and no DON'T ALLOW text is) and the welcome, login and error checks all pass.

**Budget and stop.** After run 2, lane-runs used: OT 2 of 2, AF 2 of 1, EX 2 of 2. A third run for EX would be EX 3 of 2 and would take the total past the budget of 5, so it needs an owner decision before the push.

## Declared budget overrun: EX 3 of 2 (owner approved)

- Reason: SP-10 failed on a known root cause (run 2 read a system permission dialog as the app; fixed in a4aa227 with a dialog dismissal step and an app-in-front check). Rule 20 allows a third run for a known-root-cause fix.
- Budget used before this push: OT 2 of 2, AF 2 of 1 (AF ran in run 2 by mistake), EX 2 of 2. Total 6 before this push, 7 of 5 after it.
- This push is EX only (`probe/lanes.json`: ot false, af false, ex true). No further runs, whatever the result.

## Run 3 (EX only, 47174411635, head aae370f): result and E9

- SP-12 PASS (size and SHA-256 match the pin, install Success).
- SP-10 FAIL. The keyboard's contacts dialog was dismissed ("DON'T ALLOW" tapped in sp10-post). `appInFront` is true (the Element X package is in the dump). The screen is still "Enter your account provider" with the server field showing http://10.0.2.2:8008 and "Continue" visible. The login-continue tap did not move the flow, and no error text appeared. Cause not established; this run was the last one allowed.
- SP-11, SP-13a, SP-13b-direct NOT_REACHED (blocked by SP-10). SP-14 PARTIAL (no link opened the app).
- Gates after run 3: OT SP-1 FAIL (cause inconclusive, lane dropped). EX SP-10 FAIL. Both fail, so E9 applies: stop and report. No further probe runs.

## Rescue run: one run, started by a label (declared exception)

- The probe workflow runs on `pull_request` with `types: [labeled]` only. A push to this branch starts nothing. The `gate` job fails unless `probe/lanes.json` is exactly `ex` true, `ot` true, `af` false, `ex_proxy` false. The Artefact job is removed from the file.
- The owner adds the label `probe-run-ex-ot` to the draft PR **once**. Never remove and re-add it, and never add another `probe-*` label: every `labeled` event starts a run.
- Budget: this run adds OT 1 and EX 1, so the total ends at **9 of 5** (OT 3, AF 2, EX 4). This is a declared exception approved by the owner. It is the last probe run, whatever the result.

### Rescue run checks (changes against the spike)

- SP-15 (new): the harness CA is written into the emulator's user certificate store by `probe/lib/install-ca.sh` (root write into `/data/misc/user/0/cacerts-added`, method unverified). PASS means the file is present with owner system and mode 644. Effective trust shows only in the https attempt's logcat. The system store and `adb remount` are not used.
- SP-16 (new): host-side facts, `wellknown-host.txt`: the http and https `/.well-known/matrix/client` status and body, and whether the login flows list `m.login.password`.
- SP-10 (positive rule): PASS only when Element X is the focused package and a login-form element is visible after the server step. Both attempts (https first, then http) are recorded under `attempt-https/` and `attempt-http/`. The INVALID verdicts of runs 1 and 2 stay recorded as invalid.
- SP-1 (positive rule): PASS only when `app.opentodo` is the focused app after a bounded 90 s readiness poll. The Appium session starts without auto-launch, so the probe's single `am start -W` is the first launch. Full logcat, pid-filtered logcat, crash buffer and focus dumps are saved.
- Every wait is a bounded poll (`pollUntil`). SP-13a, SP-13b-direct and SP-14 run only if Chats is reached, once, in the attempt that reached it.
- Not run locally: no emulator is available where these scripts were written. They were checked with `node --check`, `bash -n` and the dry runs (`PROBE_DRY=1`).
