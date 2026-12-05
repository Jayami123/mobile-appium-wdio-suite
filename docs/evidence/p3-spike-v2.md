# P3 spike v2: live emulator probe for OpenTodo, Artefact and Element X

Status: **`P3-OT-SMOKE-001` accepted (green runs 47493519940 and 47494056503). Element X is unstable and being measured: diagnostics added, five re-runs of `p3-ex-smoke` by the owner pending.** The sections before the rebuild are history and are kept as written.

## Runs

| Run id      | Head    | Lanes      | Lane-runs | Outcome                                                                                                     |
| ----------- | ------- | ---------- | --------- | ----------------------------------------------------------------------------------------------------------- |
| 47049995751 | 245651f | OT, AF, EX | 3         | Probe bugs found (signer regex, sign-in tap, verdicts).                                                     |
| 47050922498 | ab91f73 | OT, AF, EX | 3         | AF ran by mistake (not in the plan). OT SP-1 still FAIL. EX SP-10 read a system dialog as the app.          |
| 47174411635 | aae370f | EX         | 1         | EX SP-10 FAIL: the app is in front, but the provider screen does not advance.                               |
| 47175428318 | 2376d21 | EX         | 1         | Unplanned: started by a push before the label gate existed (completed).                                     |
| 47177101446 | e933f7a | EX         | 1         | Unplanned: started by a push before the label gate existed (cancelled).                                     |
| 47188211827 | 98febd0 | OT, EX     | 2         | Rescue run, started by the label `probe-run-ex-ot`. OT SP-1 PASS, SP-2 FAIL. EX SP-10 FAIL (both attempts). |
| 47191427051 | 63a5c6b | OT, EX     | 2         | Final fixed-script run. EX SP-10 PASS over https, SP-11 test bug. OT SP-3 test bug.                         |
| 47400560542 | e104ff1 | OT, EX     | 2         | Last capped run (owner-approved reopen). See below.                                                         |

Budget used before the rescue run: OT 2 of 2, AF 2 of 1, EX 3 of 2. Total 7 of 5. With the rescue run (OT +1, EX +1) the declared total is OT 3, AF 2, EX 4 = **9 of 5**, a declared exception approved by the owner. Two more `probe-ex` jobs ran on pushes before the label gate existed and are not in that count: run 47175428318 (head 2376d21, completed) and run 47177101446 (head e933f7a, cancelled). Whether they count is the owner's decision.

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

## Rescue run (47188211827, head 98febd0, event `pull_request` labeled, jobs gate, probe-ex, probe-ot, no af job)

Run URL: https://github.com/Jayami123/mobile-appium-wdio-suite/actions/runs/47188211827. All jobs concluded `success`; that only means the probe scripts ran. The verdicts are below. The artifact scan passed in CI, and a local scan of the downloaded artifacts found no key or credential value (the only match was public example data in OpenTodo's `openapi.json`).

| Check                  | Lane | Rule                                    | Verdict           | Evidence file                                 | Note                                                                   |
| ---------------------- | ---- | --------------------------------------- | ----------------- | --------------------------------------------- | ---------------------------------------------------------------------- |
| SP-15                  | EX   | CA file present, owner system, mode 644 | PASS              | `ex/sp15.json`, `ex/sp15.txt`                 | Hash 7d6fca86. Effective trust was not shown (see U2).                 |
| SP-16                  | EX   | host-side well-known on http and https  | INFO              | `ex/wellknown-host.txt`                       | Answers U1.                                                            |
| SP-12                  | EX   | APK size and SHA-256 match the pin      | PASS              | `ex/results.json`                             |                                                                        |
| SP-10 (https)          | EX   | positive rule                           | FAIL              | `ex/attempt-https/result.json`, `ex/ui/005-*` | TEST BUG. The keyboard contacts dialog covered the form; see below.    |
| SP-10 (http)           | EX   | positive rule                           | FAIL              | `ex/attempt-http/result.json`, `ex/ui/029-*`  | Spinner on the provider screen for the whole 45 s poll. Cause unknown. |
| SP-11                  | EX   | Chats visible                           | NOT_REACHED       | `ex/results.json`                             | Blocked by SP-10.                                                      |
| SP-13a, 13b-direct, 14 | EX   | as spike                                | NOT_REACHED       | `ex/results.json`                             | Blocked by SP-11. Not retried.                                         |
| SP-1                   | OT   | `app.opentodo` focused after the poll   | PASS              | `ot/results.json`, `ot/dumpsys-sp1-final-*`   | Focused `.SetupActivity` after 1 s. COLD start. No crash lines.        |
| SP-3                   | OT   | as spike                                | PASS, but INVALID | `ot/ui/005-*`, `ot/ui/006-*`                  | False pass; see below.                                                 |
| SP-2                   | OT   | as spike                                | FAIL              | `ot/results.json`                             | Task list, add-task and settings screens not reached.                  |
| SP-4                   | OT   | INFO                                    | INFO (unknown)    | `ot/results.json`                             | No cookie file, no token pref keys, apps count 0 before and after.     |

**Lane gates.** EX needs SP-12, SP-10 and SP-11 PASS: SP-10 failed, so EX fails. OT needs SP-1, SP-2 and SP-3 PASS: SP-2 failed, and SP-3's pass is invalid, so OT fails. **Both lanes fail: E13.** No further run, no second look.

**U1 answered.** Synapse already served the client well-known on port 8008 before the front existed: `HTTP/1.1 200`, body `{"m.homeserver":{"base_url":"http://10.0.2.2:8008/"}}` (`Server: Synapse/1.166.0`). The https front answers `200` with `{"m.homeserver":{"base_url":"https://10.0.2.2:8448"}}` (`Server: nginx/1.28.3`). So the decision PDF's premise (no well-known on 8008) was wrong, and a missing well-known does not explain the earlier runs.

**U2 not answered.** The https attempt never entered the address (see below), so whether Element X v26.11.1 honours the user CA is still unknown. The https attempt's app log has no TLS or certificate lines (the system resolver's DNS-over-TLS line is not Element X). Element X's own SDK logs do not appear in logcat, so logcat cannot answer U2 for this app.

**U3 partly answered.** The root write into `/data/misc/user/0/cacerts-added` worked (SP-15 PASS: owner system, mode 644). Whether the app trusts it is untested.

**EX causes.**

- https attempt: **TEST BUG.** Typing into the provider field makes the keyboard show its contacts permission dialog. The probe looked for Continue before dismissing the dialog (`continueFound` false, `fieldKept` false, typing "NOT verified"), then polled 45 s without dismissing it. Only the post-poll step dismissed it. The attempt never tested the product.
- http attempt: no dialog was showing. The provider screen showed `http://10…` in the field, a spinner, and Continue greyed out (screenshot `ex/ui/029-attempt-http-provider-typed.png`). The page source stayed identical for the whole 45 s. So the app was waiting on something. The probe did not tap Continue (the dump had no nodes to match), so what started the request is unknown. The cause is still unknown.

**OT cause for the spike's SP-1 failure: still unknown, one hypothesis fits.** This run created the Appium session with `autoLaunch` false and launched once with `am start -W`: `Status: ok`, `LaunchState: COLD`, focused `app.opentodo/.SetupActivity` in 1 s, no already-running text. The spike's session auto-launched the app, and its `am start` then reported "already running". That matches U5's third hypothesis, but the spike's focus was never captured, so this is not proven.

**OT SP-3 false pass.** The probe typed the address ("NOT verified") and its connect matcher tapped the link "USE OPENTODO AWAY FROM HOME". That opened the public docs page `open-todo.app/docs/self-hosting/home-assistant-addon/` in the WebView (page source title "Running as a Home Assistant add-on · OpenTodo docs"). The "sign-in form" was an input on that docs page. The bearer check passing (HTTP 200) only proves the server works, not that the app reached it. SP-3 is therefore INVALID, like SP-10 in runs 1 and 2. Label: TEST BUG.

## Final run (47191427051, head 63a5c6b, event `pull_request` labeled, jobs gate, probe-ot, probe-ex)

Run URL: https://github.com/Jayami123/mobile-appium-wdio-suite/actions/runs/47191427051. Fixed scripts: dialog guard around every action, exact ids from run 47188211827, every tap asserts the next screen. All jobs `success` means only that the scripts ran. A local scan of the downloaded artifacts found no key or credential value.

**Budget, all runs that started a lane job (the cancelled one included):** OT 4, AF 2, EX 7 = **13 lane-runs against a plan of 5**. Seven of the thirteen were declared or approved by the owner; 47175428318 and 47177101446 were unplanned push-triggered runs (lesson: a gate must exist before probe code is pushed, and every run id belongs in this table).

| Check                  | Lane | Rule                                    | Verdict         | Evidence file                                                    | Note                                                                 |
| ---------------------- | ---- | --------------------------------------- | --------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------- |
| SP-15                  | EX   | CA file present, owner system, mode 644 | PASS            | `ex/sp15.json`                                                   |                                                                      |
| SP-16                  | EX   | host-side well-known                    | INFO            | `ex/wellknown-host.txt`, `ex/control-logs.txt`                   | Same bodies as the rescue run.                                       |
| SP-12                  | EX   | APK matches the pin                     | PASS            | `ex/results.json`                                                |                                                                      |
| SP-10 (https)          | EX   | positive rule                           | **PASS**        | `ex/attempt-https/result.json`, `ex/ui/005-*`                    | Login screen after 4 s (spinner 1 s). Element X trusted the user CA. |
| SP-10 (http)           | EX   | positive rule                           | FAIL            | `ex/attempt-http/result.json`, `ex/attempt-http/server-logs.txt` | Spinner for the whole 45 s. No request from the app reached Synapse. |
| SP-11                  | EX   | Chats visible                           | FAIL (TEST BUG) | `ex/ui/007-attempt-https-password-field-missing.*`               | The keyboard hid the password field; see below.                      |
| SP-13a, 13b-direct, 14 | EX   | as spike                                | NOT_REACHED     | `ex/results.json`                                                | Blocked by SP-11. Not retried.                                       |
| SP-1                   | OT   | `app.opentodo` focused after the poll   | PASS            | `ot/results.json`                                                | Second PASS: COLD start, `.SetupActivity`, 1 s.                      |
| SP-3                   | OT   | as spike, real setup flow               | FAIL (TEST BUG) | `ot/ui/005-*`, `ot/ui/006-*`                                     | The app needs a second tap on CONNECT ANYWAY; see below.             |
| SP-2                   | OT   | as spike                                | NOT_REACHED     | `ot/results.json`                                                | Blocked by SP-3.                                                     |
| SP-4                   | OT   | INFO                                    | INFO (unknown)  | `ot/results.json`                                                |                                                                      |

**Lane gates.** EX needs SP-12, SP-10 and SP-11 PASS: SP-11 failed, so EX fails. OT needs SP-1, SP-2 and SP-3 PASS: SP-3 failed, so OT fails. **Both lanes fail: E13, and under the owner's decision both are dropped. No further run.** Part C was not started. Nothing was built for Bitwarden.

**U1, U2 and U3 answered (Element X v26.11.1, Synapse v1.166.0).**

- Element X **accepts a user-installed CA**. The https attempt's access logs (`ex/attempt-https/server-logs.txt`) show requests with the user agent `Element X/26.11.1` on the TLS front and on Synapse: `GET /.well-known/matrix/client`, `/_matrix/client/versions`, `/_matrix/client/v1/auth_metadata` (404), `/_matrix/client/v3/login` (200). Issue #3152's claim does not hold for this version and this method (root write into `cacerts-added`).
- The control shows the logs can prove traffic: the host-side curls of SP-16 appear in `ex/control-logs.txt` (3 well-known and 3 matrix lines).
- Over http no Element X request reached Synapse or the front in 45 s (`ex/attempt-http/server-logs.txt` has no `Element X` user agent). The ten `well-known` lines in that window are the TLS front's healthcheck (`curl/8.17.0` from 127.0.0.1, every 5 s). The probe's `reachedServer` field counted them, so for the http attempt it reads `true` wrongly: ignore it. Why the app sent nothing over http is **still unknown** (`dumpsys connectivity` is saved in `ex/attempt-http/`).
- The login screen's ids are now observed: `login-email_username`, `login-password`, `login-continue`.
- The keyboard's contacts permission was revoked, flagged user-fixed and set to ignore up front (`ex/ime-contacts.json`: all three commands exited 0, `granted=false`). No dialog was dismissed by the guard in this run. A non-modal "Suggest contact names?" bar still shows above the keyboard.

**EX SP-11, TEST BUG.** After the username was typed, the keyboard covered the lower part of the 320x640 screen. UiAutomator lists only visible nodes, so the password field was not in the page source and the exact matcher found nothing (screenshot `ex/ui/007-attempt-https-password-field-missing.png`). The probe should have hidden the keyboard or scrolled before the next field. The product was not tested past the username.

**OT SP-3, TEST BUG.** Typing `http://10.0.2.2:8082` and tapping CONNECT shows the app's own warning: "This address is on your local network and isn't encrypted: others on the same network could read what you send. Tap again to connect anyway." The same button id (`app.opentodo:id/connect`) then reads "CONNECT ANYWAY". The probe expected the WebView after one tap and never made the second tap. This is the app's designed behaviour for a plain-http address, not a defect. WebView URL host, sign-in form and SP-2 were never reached.

**Open items for the maintainer.** Both failures are probe bugs, not product bugs. The evidence now shows how each flow works (Element X over https with the harness CA; OpenTodo's two-tap connect). The owner's rule still drops both lanes. Reopening either needs a new decision and a new budget.

## Last capped run (47400560542, head e104ff1, event `pull_request` labeled, jobs gate, probe-ot, probe-ex)

Run URL: https://github.com/Jayami123/mobile-appium-wdio-suite/actions/runs/47400560542. It is the only new probe run for the label at that head. All jobs `success` means only that the scripts ran. A local scan of the downloaded artifacts found no key or credential value. Only two fixes were made since run 47191427051: hide the keyboard before the Element X password field, and follow OpenTodo's two-tap CONNECT.

**Budget, all runs that started a lane job (the cancelled one included):** EX 8, OT 5, AF 2 = **15 lane-runs against a plan of 5**.

| Check                  | Lane | Rule                                  | Verdict        | Evidence file                                                                | Note                                                                                                                                                                                                                                  |
| ---------------------- | ---- | ------------------------------------- | -------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SP-12, SP-15           | EX   | APK matches pin; CA written           | PASS           | `ex/results.json`, `ex/sp15.json`                                            |                                                                                                                                                                                                                                       |
| SP-16                  | EX   | host-side well-known                  | INFO           | `ex/wellknown-host.txt`                                                      | Unchanged.                                                                                                                                                                                                                            |
| SP-10 (https)          | EX   | positive rule                         | PASS           | `ex/attempt-https/result.json`                                               | Login screen after 4 s.                                                                                                                                                                                                               |
| SP-10 (http)           | EX   | positive rule                         | FAIL           | `ex/attempt-http/result.json`                                                | Spinner 46 s. Unknown, as before.                                                                                                                                                                                                     |
| SP-11                  | EX   | Chats visible                         | **PARTIAL**    | `ex/ui/009-attempt-https-sp11-step-*`, `ex/attempt-https-keyboard-hide.json` | Signed in; stopped at "Allow notifications and never miss a message" (OK / Not now). The probe never tapped "Not now": the text node has `clickable=false` inside a clickable parent and the loop filtered on `clickable`. Probe bug. |
| SP-13a, 13b-direct, 14 | EX   | as spike                              | NOT_REACHED    | `ex/results.json`                                                            | Blocked by SP-11.                                                                                                                                                                                                                     |
| SP-1                   | OT   | `app.opentodo` focused after the poll | PASS           | `ot/results.json`                                                            | Third PASS.                                                                                                                                                                                                                           |
| SP-3                   | OT   | real setup flow, WebView host         | **PASS**       | `ot/results.json`, `ot/ui/*sp3-warning*`                                     | Path `warning-then-second-tap`. WebView URL `http://10.0.2.2:8082/` (devtools, 2 pages). Docs site not opened. Sign-in form left, task list seen.                                                                                     |
| SP-2                   | OT   | as spike                              | **PARTIAL**    | `ot/results.json`                                                            | Reached setup, sign-in, tasks, add-task; settings not reached. 15 of 21 interactive nodes named, 6 unnamed (three are EditTexts, three are full-screen views).                                                                        |
| SP-4                   | OT   | INFO                                  | INFO (unknown) | `ot/results.json`                                                            |                                                                                                                                                                                                                                       |

**Fix 1 worked.** `driver.hideKeyboard()` succeeded on the first call (`passwordVisible: true`), the password was typed (verified), and the sign-in reached the app. Element X trusted the user CA again (https access logs carry the `Element X/26.11.1` user agent).

**Fix 2 worked.** The warning path was taken, with the text "This address is on your local network and isn't encrypted: others on the same network could read what you send. Tap again to connect anyway." and the button reading "CONNECT ANYWAY". After the second tap the app's own WebView showed the harness host.

**http spinner (EX SP-10 http).** Still unknown. Two Synapse access lines in that window are `{@qa-alice:p3.test}` POSTs that took about 30 s each; they are most likely the https session's sync long-polls finishing after the app was stopped, since the http attempt never reached a login screen. No new Element X request for `http://10.0.2.2:8008` is in the logs.

**Lane gates, applied as written.**

- EX needs SP-12, SP-10 and SP-11 PASS. SP-11 is PARTIAL. The rescue prompt says a PARTIAL SP-11 needs its reason and an owner decision; the reason is above (probe bug, a prompt "Not now" was not tapped). Chats was not seen.
- OT needs SP-1, SP-2 and SP-3 PASS. SP-3 and SP-1 pass, SP-2 is PARTIAL (the spike's PARTIAL: at least three screens reached, but not all five and not every control named). A PARTIAL is not a PASS.
- Under the owner's final drop rule neither lane has all-PASS gate checks. Nothing further is run. Part C was not started, and nothing was built for Bitwarden. Whether the PARTIAL results are accepted is the owner's decision.

## Owner ruling and Part C result (smokes, runs 47403346307, 47404204068, 47405274481)

**Owner ruling.** Accept both PARTIAL gates and go to Part C for EX and OT, with this binding condition: no more probe runs (PR #9 stays a draft and is not pushed again); the EX smoke must reach Chats (dismiss the notifications screen through the clickable parent of "Not now", then assert Chats by a stable id taken from the dump); the OT smoke must reach settings (resource-ids, not labels, never the loose SP-2 matchers); each smoke gets at most 2 CI attempts to prove its missing screen (stop-loss rule 20); a smoke that still cannot reach it drops, its Part C code leaves the PR, and Bitwarden is recommended for that slot with nothing built for it.

**Attempts.**

| Run         | Head    | EX smoke                                                                                                                                                                                                                                      | OT smoke                                                                                                                                                                                                                                             | Counted                                                                                                                                      |
| ----------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 47403346307 | ba60b6d | failed before the app started: the run scripts compiled `dist/` only, so the spec file did not exist                                                                                                                                          | same                                                                                                                                                                                                                                                 | No. No product contact. Declared judgment call; the maintainer may count it, which changes nothing below because both lanes drop either way. |
| 47404204068 | 30a51a9 | reached the login screen, then failed typing the Matrix user id: `adb input text` refused "@" (TEST BUG)                                                                                                                                      | connected, passed both CONNECT taps, then failed typing the owner email for the same reason (TEST BUG)                                                                                                                                               | Attempt 1                                                                                                                                    |
| 47405274481 | 1c4ef45 | signed in (server, user, password and Continue steps verified), then `getPageSource` timed out ("root AccessibilityNodeInfo", 10.5 s) while the app was busy after login; the poll did not tolerate that error (TEST BUG). Chats not reached. | signed in and reached the task list (dump 006), then a modal "Thanks for installing OpenTodo" opened; the step order treated the task list as final and tapped "Open menu" under the modal, which found no element (TEST BUG). Settings not reached. | Attempt 2                                                                                                                                    |

**Verdict per lane.**

- **EX: DROPPED.** The screen the condition requires, Chats, was not reached in two counted attempts. The causes are defects in my own test code (an adb typing limit, then an unguarded page-source timeout), not a product finding. The attempt budget is spent, so the drop rule applies. Recommendation for this slot: **Bitwarden**, with nothing built for it here.
- **OT: DROPPED.** Settings was not reached in two counted attempts. The causes are again my own test code (the "@" typing limit, then a welcome dialog that opens after the task list is first shown). Recommendation for this slot: **Bitwarden**, with nothing built for it here.
- A stable Chats id and OpenTodo's drawer and settings markers were never captured, so no selector for them exists in this repo and none was guessed into the trunk.

**Removed from the PR.** The page objects, the two specs, the two run scripts, the two CI jobs, the `smoke:*` package scripts and the helpers that only they used (`src/oracles/ui.ts`, `src/oracles/emulator.ts`, `src/fixtures/product-seed.ts` and their tests). They stay in git history at `1c4ef45`. Kept on the trunk because they come from run artifacts: the `apps/pins.json` package and launch activity for Element X (`io.element.android.x`, `io.element.android.x.MainActivity`) and OpenTodo (`app.opentodo`, `app.opentodo.MainActivity`), read from `aapt2 dump badging` in run 47400560542.

**Facts the attempts added (all from artifacts of runs 47404204068 and 47405274481).**

- Element X over https with the harness CA in the user store: server step, login form, username, password and Continue all accepted; `driver.hideKeyboard()` exposed `login-password`.
- The IME contacts prompt could be turned off before launch (`pm revoke`, `pm set-permission-flags`, `appops set` all exited ok), and the user CA was written with owner system, mode 644 (hash 7d6fca86).
- OpenTodo: the setup screen, the plain-http warning, the second CONNECT tap and the sign-in form all work from `app.opentodo:id/address` and `app.opentodo:id/connect`. After sign-in the task list shows, then a modal opens with exact names "Close" and "Start using OpenTodo".
- Secret scans of both artifacts passed.

**OBSERVATION (OpenTodo accessibility, not a product bug).** In the SP-2 dumps of run 47400560542, 6 of 21 interactive nodes had no accessible name: three EditText fields and three full-screen clickable views. The WebView also exposes no resource-ids other than `root` and `content`, so automation there depends on exact accessible names. This is an OBSERVATION from one version (1.11.0) and one device size. It is not proven against upstream and is not labelled PRODUCT BUG.

## Outcome

- After the last capped run neither lane has all gate checks at PASS: EX SP-11 is PARTIAL (probe bug at the notification prompt) and OT SP-2 is PARTIAL (settings not reached). E13 applied after the rescue run and after the final run; after this run the result is two PARTIAL gates and the decision is the owner's. Nothing is invented as a replacement.
- What is now proven: Element X v26.11.1 signs in against the harness Synapse over https with the harness CA installed as a user certificate (login screen, trusted CA, sign-in accepted). OpenTodo v1.11.0 connects to the harness over http through its two-tap warning, shows the harness host in its own WebView, signs in and shows a task list.
- Not proven: Element X reaching the Chats list, and its behaviour over http (unknown). OpenTodo's settings screen and its accessibility naming (6 of 21 interactive nodes unnamed).
- Artefact is still the only lane with usable evidence from the spike (SP-7 PASS, SP-6 PARTIAL).

## Deferred and not done

- Part C: the two smokes were built and run (see the section above); both lanes dropped under the owner's condition.
- Artifact copies to `docs/evidence/p3-spike-v2/`: not done. The artifact names above stay valid for 14 days.
- Known issue: **actionlint** has not run. Its download was denied, and CI does not run it.
- Not verified: the Element X post-login screen, the link handling, whether Element X trusts the user CA (U2), and OpenTodo past the setup screen.

## Rebuild, 5 Dec 2026

**Owner ruling (5 Dec).** Keep Element X and OpenTodo; do not move to Bitwarden; fix the method, not the apps. This reopens the two lanes dropped in the section above.

**Budget rule.** Fresh budget for the rebuilt method. Discovery is uncounted. At most 2 counted CI attempts per lane in the proof phase, a root-caused note before attempt 2, and a lane that fails both drops. A second discovery run is allowed only if the first died before the app screen for an environment or CI cause. Local runs prove nothing for the verdict. The spike total stays as recorded above (15 lane-runs against a plan of 5), and run 47403346307 stays uncounted (specs not compiled).

**Method.** The WebdriverIO 10.2.0 test runner with `@wdio/appium-service`, element API actions, one tolerant wait for the UiAutomator2 root-node error, a table of interrupt handlers with a quiet period, and failure capture through adb. WebdriverIO's `waitUntil` keeps polling when its condition throws and reports the error only at the timeout, so the wait wraps the condition (`src/mobile/ready.test.ts`). The local emulator loop was stopped for slow Google downloads, not for any virtualisation finding.

### Runs

| Run id      | Head    | Lane | Counted        | Job result                         | Required screen       | Label    |
| ----------- | ------- | ---- | -------------- | ---------------------------------- | --------------------- | -------- |
| 47488304327 | 0bbc535 | EX   | No (discovery) | success (never asserts), job 2m47s | Chats: not reached    | TEST BUG |
| 47488304327 | 0bbc535 | OT   | No (discovery) | success (never asserts), job 4m00s | Settings: not reached | TEST BUG |

`check` and `p3-foundation-spike` also passed in this run. Artifacts: `p3-discovery-ex-47488304327` and `p3-discovery-ot-47488304327` (14-day retention). In both, `redact-artifacts` changed 0 files and the secret scan had 0 hits, so no credential reached the logs. Neither Appium log has a root-node error, so the `waitForIdleTimeout` experiment was not run.

### Element X, discovery result

- Reached: CA written (hash 7d6fca86), cold launch of `.MainActivity`. No screen after that was read.
- **Cause, TEST BUG.** The spec installed the CA after the Appium session existed, and the install runs `adb root`, which restarts adbd. `elementx/appium-server.log` shows the session created at 06:21:50.298 and both the instrumentation process and logcat ending with code 255 at 06:21:50.417. Every later command failed with "instrumentation process is not running". The old smoke installed the CA before it opened the session.
- `elementx/failure-sign-in/screen.png` shows "Please wait…" with a spinner right after launch. The sign-in was never tried.
- Unknown: the screens after login, the Chats marker, whether `setValue` works on Element X's fields, and why the app goes quiet after sign-in.

### OpenTodo, discovery result

- Reached: setup screen, plain-http warning, "CONNECT ANYWAY", the WebView sign-in form, sign-in. `setValue` worked on the native address field and on the WebView email field (both read back) and was used for the password (32 characters, not read back).
- The welcome dialog "Thanks for installing OpenTodo" was first seen 2.5 s after the sign-in tap (`opentodo/run/003-welcome-dialog.xml`). "Open menu" had not been seen before it. The handler closed it with the exact "Close" button.
- **A second first-run screen opened next:** a sheet, Dialog "Add your first task", "Step 1 of 3", with a Button "Close" (`opentodo/run/004-final.xml`, `004-final.png`). It was not in the handler table. "Open menu" stayed out of the accessibility tree for the 90 s of the next two steps.
- **Cause, TEST BUG.** The handler table did not cover this sheet. It is the app's own first-run tour, not a defect.
- Unknown: the drawer and the Settings screen. No Settings marker exists yet.

### Frozen markers

None. No marker is added to the code for Chats or Settings.

### Second and last discovery run (47489363149, head 02af594)

**Owner ruling on E6.** One more uncounted discovery run, and no third. A required screen still not reached goes into counted attempt 1 with the best evidence available.

**Changes before it.** The CA is installed in the runner's `onPrepare`, before any Appium session, and `src/mobile/prepare.test.ts` holds that ordering. OpenTodo got a handler for the "Add your first task" sheet. On a failed step, discovery saved a dump and a screenshot, tried the exact words Close, Not now, Skip, Got it, Maybe later, OK once each, recorded which one worked, and went on.

| Run id      | Head    | Lane | Counted        | Job result                         | Required screen       |
| ----------- | ------- | ---- | -------------- | ---------------------------------- | --------------------- |
| 47489363149 | 02af594 | EX   | No (discovery) | success (never asserts), job 4m18s | Chats: **reached**    |
| 47489363149 | 02af594 | OT   | No (discovery) | success (never asserts), job 3m27s | Settings: not reached |

`check` and `p3-foundation-spike` also passed. Artifacts: `p3-discovery-ex-47489363149` and `p3-discovery-ot-47489363149`. `redact-artifacts` changed 0 files and the secret scan had 0 hits in both. Neither Appium log has a root-node error, so the `waitForIdleTimeout` experiment was not run.

#### Element X

Every sign-in step passed. Typing: server address with `setValue` (read back); user id: `setValue` did not take, `mobile: type` did (read back); password with `setValue` (not read back; the sign-in succeeded).

Overlays after the login tap, in order:

| #   | Screen                                                              | Closed by                      | Dump (`elementx/run/`)                         |
| --- | ------------------------------------------------------------------- | ------------------------------ | ---------------------------------------------- |
| 1   | "Allow notifications and never miss a message"                      | its handler, "Not now"         | `009-after-login-overlay-ex-notifications.xml` |
| 2   | "Help improve Element X" (analytics consent)                        | dismiss list, "Not now" (text) | `011-after-login-unknown-1.xml`                |
| 3   | "Error ... Reason: No distributors available." (push notifications) | dismiss list, "OK" (text)      | `013-after-login-unknown-2.xml`                |

Then the Chats screen, first seen 52 s after the login tap, a time that includes two 15 s waits before the dismiss passes, and stable for 30 s. **Marker frozen: resource id `home_screen-settings`** (`014-after-login-screen-4.xml`, `016-final.xml`; text "Chats" is on the same screen). A "Back up your chats" card sits on that screen and does not hide the marker. Screens 2 and 3 now have handlers in the table.

Why Element X went quiet after sign-in in run 47405274481 is **still unknown**: no root-node stall happened in this run.

OBSERVATION, not labelled a product bug: overlay 3 reports no push distributor. This is the F-Droid build on an emulator image where none was installed.

#### OpenTodo

Every sign-in step passed, with `setValue` on all three fields. The welcome dialog was already in the first dump after the sign-in tap, about 2 s later, and "Open menu" had not been seen before it.

Overlays, in order: (1) "Thanks for installing OpenTodo", closed by its handler; (2) "Add your first task", "Step 1 of 3", closed by its handler with one "Close". No further overlay appeared.

Then the task list, free of overlays for 8 s (`opentodo/run/011-task-list-done.xml`: buttons "Open menu", "Display options", "Inbox menu", "Add task"), and the drawer after "Open menu" (`012-drawer-done.xml`).

**Settings was not reached.** The drawer has no element with the exact text "Settings", in view or after a scroll attempt. Its buttons are "Workspace: Personal", "Search and commands", "Calendar", "MORE", "PROJECTS , 0 ITEMS", "All projects", "Find in the sidebar", "Add or fold projects", "QA Owner", "Notifications", "Synced · Live updates connected" and "OpenTodo v1.11.0". The dismiss pass found nothing from the list. Label: **TEST BUG** (the assumed path, drawer then a "Settings" entry, is wrong). Which of those buttons leads to Settings is **unverified**; the account button "QA Owner" is the first candidate. No Settings marker is frozen.

#### After the run

The discovery jobs, specs and scripts were removed from the PR (they stay in history at `02af594`).

## Phase 3: proof (counted)

**Owner ruling at H2.** Go to Phase 3. At most 2 counted attempts per lane, a root cause before attempt 2, and a lane that fails both drops. A pass needs the owner's second green run before a case id moves to the README pass table. For OpenTodo, first find Settings from evidence; the final spec must use one path and one marker and must not search.

### Where OpenTodo's Settings lives (read from the v1.11.0 source, commit 33bd8bd, read only)

- "Open **Settings** from the menu of your name at the bottom of the sidebar": [docs/settings.md line 16](https://github.com/OpenTodoApp/OpenTodo/blob/v1.11.0/docs/settings.md?plain=1#L16).
- The account control is named `user.name || user.email`: [web/src/app/SidebarFooter.tsx line 42](https://github.com/OpenTodoApp/OpenTodo/blob/v1.11.0/web/src/app/SidebarFooter.tsx#L42), the menu at [line 52](https://github.com/OpenTodoApp/OpenTodo/blob/v1.11.0/web/src/app/SidebarFooter.tsx#L52). In the drawer dump of run 47489363149 this is the button "QA Owner", the seeded owner's name.
- Its menu item "Settings": [line 61](https://github.com/OpenTodoApp/OpenTodo/blob/v1.11.0/web/src/app/SidebarFooter.tsx#L61). "Sign out", an item of that menu: [line 68](https://github.com/OpenTodoApp/OpenTodo/blob/v1.11.0/web/src/app/SidebarFooter.tsx#L68).
- On a narrow screen the page it opens is headed "Settings": [web/src/app/SettingsView.tsx lines 133-136](https://github.com/OpenTodoApp/OpenTodo/blob/v1.11.0/web/src/app/SettingsView.tsx#L133-L136).

The path is therefore: "Open menu", the "QA Owner" button, "Settings". The candidate list was not needed. No dump of the Settings page existed before attempt 1, so its marker there is taken from the source: the exact text "Settings" with the account menu's "Sign out" gone.

### Smoke specs

- Element X (P3-EX-SMOKE-001): install the CA before the session, launch, sign in to `https://10.0.2.2:8448` as the seeded Alice, close known overlays by their handlers, assert `home_screen-settings`. Observed behaviour: `setValue` does not take on the user id field, so that field is typed with `mobile: type` (run 47489363149).
- OpenTodo (P3-OT-SMOKE-001): address, first tap, assert the warning and "CONNECT ANYWAY", second tap, assert the WebView shows only `10.0.2.2:8082` (devtools socket), sign in, close the two first-run overlays, open Settings, assert the marker.
- Each field has one typing method and there is no fallback. The old smoke's "logcat holds no seeded credential" check is not in these specs; artifacts, logcat included, still pass the secret scan before upload.

OBSERVATION, not a product bug: Element X reports "No distributors available" for push notifications, because the CI emulator image has no push distributor.

### Counted attempt 1 (run 47492949253, head f23171e)

| Run id      | Head    | Lane | Counted         | Verdict  | Label    | Job         |
| ----------- | ------- | ---- | --------------- | -------- | -------- | ----------- |
| 47492949253 | f23171e | EX   | Yes (attempt 1) | **FAIL** | TEST BUG | p3-ex-smoke |
| 47492949253 | f23171e | OT   | Yes (attempt 1) | **PASS** | none     | p3-ot-smoke |

`check` (86 tests, 86 pass) and `p3-foundation-spike` passed. Artifacts `p3-ex-smoke-47492949253` and `p3-ot-smoke-47492949253`; redaction changed 0 files and the secret scan had 0 hits.

**OpenTodo, PASS.** Warning and "CONNECT ANYWAY" asserted; the WebView showed only `10.0.2.2:8082`; sign-in; "ot-welcome" and "ot-first-task" closed by their handlers; "Open menu", "QA Owner", "Settings"; Settings page shown (`opentodo/run/013-settings.xml`, `013-settings.png`). The path from the source held on the first try. The marker is now frozen from that dump: a `TextView` with the exact text "Settings". The menu entry with the same word is a `MenuItem` (`012-account-menu.xml`).

**Element X, FAIL.** Failing step: `server` ("server read-back after setValue: not ready within 15 s").

- Evidence: the failure capture shows the field reading `matrix.orghttps://10.0.2.2:8448` (`elementx/failure-*/page-source.xml`, `screen.png`). `appium-server.log`: the `clear` that `setValue` sends returned 200 at 07:15:43.289, the text was sent at .291, and every later read returned the appended value.
- **Root cause, TEST BUG:** the field starts prefilled with "matrix.org", and the spec typed without confirming that the clear had taken effect. The likely reason it did not is timing, from one fail and one pass: here the clear was sent 0.4 s after the tap that opened the screen; in discovery run 47489363149 it was sent 2.0 s after, and it worked.
- **Fix before attempt 2:** on the server screen, wait for 8 s without an interrupt, press the field's own "Clear" button, wait until the field no longer reads the prefill, then type. No retry is added; if the clear does not take, the step fails by that name.

### Counted attempt 2 for Element X (run 47493519940, head 4d68e85)

| Run id      | Head    | Lane | Counted                                  | Verdict  | Job time |
| ----------- | ------- | ---- | ---------------------------------------- | -------- | -------- |
| 47493519940 | 4d68e85 | EX   | Yes (attempt 2)                          | **PASS** | 3m04s    |
| 47493519940 | 4d68e85 | OT   | No (re-run by the same push, after pass) | green    | 2m25s    |

`check` (86 tests, 86 pass, 0 fail, 0 skipped) and `p3-foundation-spike` passed. Redaction changed 0 files and the secret scan had 0 hits.

**Element X, PASS.** The server field's prefill was cleared with its "Clear" button and confirmed, then the address, user id and password were typed. "ex-notifications", "ex-analytics" and "ex-push-error" were closed by their handlers, in that order, and `home_screen-settings` stayed free of overlays for 8 s (`elementx/run/012-chats.xml`, `012-chats.png`). The pass is consistent with the attempt 1 root cause; it does not by itself prove the timing explanation.

**OpenTodo, second green.** Same path, now asserting the marker frozen from the first passing dump (`opentodo/run/013-settings.xml`). This run came from the push for Element X's attempt 2. Between the two green runs the marker selector changed from the one taken from source to the one taken from the dump.

### Verdict

| Lane | Verdict | Required screen and marker                          | Counted attempts used | Green runs on the final spec                            |
| ---- | ------- | --------------------------------------------------- | --------------------- | ------------------------------------------------------- |
| EX   | PASS    | Chats, resource id `home_screen-settings`           | 2 of 2                | 1 (47493519940)                                         |
| OT   | PASS    | Settings, `TextView` with the exact text "Settings" | 1 of 2                | 1 (47493519940), plus 47492949253 on the earlier marker |

Neither lane drops, and Bitwarden is not needed for either slot. Spike totals before the rebuild stay as recorded above (15 lane-runs against a plan of 5). Artifacts are kept for 14 days.

Still unknown: why Element X went quiet after sign-in in run 47405274481. No root-node stall happened in any run of the rebuilt method, so the `waitForIdleTimeout` experiment was never run.

The push that adds this section starts both smokes once more. That run is not a counted attempt; its result is recorded in the PR body.

### The run after the verdict (47494056503, head c152491, not a counted attempt)

| Lane | Result  | Note                                                    |
| ---- | ------- | ------------------------------------------------------- |
| EX   | **red** | "chats: not ready within 120 s"                         |
| OT   | green   | Second consecutive green with the marker from the dump. |

`check` (86 tests, 86 pass, 0 fail, 0 skipped) and `p3-foundation-spike` passed. Secret scans had 0 hits. Only documentation and the package description differ from head 4d68e85, where Element X passed.

**Element X.** Every step up to the login tap (07:29:09) passed. The failure capture's screenshot, taken at about 07:31, still shows the sign-in page with a spinner on "Continue" (`elementx/failure-*/screen.png`); no interrupt fired and Chats never appeared. In that window single element searches took 20 to 38 s (`appium-server.log`), against well under a second before the tap. There is no root-node error. The UiAutomator2 process ending at 07:31:31 comes after the step had already timed out, while the failure capture and teardown were running. `page-source.xml` could not be taken.

**Label: ENVIRONMENT, likely but unproven. Cause not established.** The artifacts do not show whether Synapse received or answered the login request, because the server's logs are not saved. This is one run, so it is not labelled a product bug. It may be related to the quiet period seen after sign-in in run 47405274481; that is not shown either.

**Effect on the verdict.** Element X's counted pass stands (attempt 2), but it has no second consecutive green run, so `P3-EX-SMOKE-001` is not ready for a pass table. Since the sign-in passed in runs 47489363149 and 47493519940 and hung in this one, treat the lane as unstable until the cause is known. No change was made after this run.

## Owner ruling on E8 and the Element X stability measurement

**P3-OT-SMOKE-001 is accepted** by the owner. Its second green run is 47494056503 (head c152491), after 47493519940 (head 4d68e85), with the spec unchanged between them. It is in the README pass table. Earlier lines in this file that say no case id has moved were true when written.

**Element X: diagnostics added, capture only.** No timeout, wait, emulator setting or Element X spec step changed.

- Every run prints in the job log: the emulator accel check, whether the emulator process holds KVM handles, emulator cores and RAM, and the duration of each element search (from the Appium server log; also saved as `search-times.txt`).
- On any failure, while the emulator and harness are still up, `elementx/diagnostics/` gets: the harness container logs since the run started, the full logcat buffer, `top -n 1` and `/proc/loadavg`. The failure capture also saves `/proc/loadavg` at the moment of failure.
- Access logs are written when a request is answered, so a login that is still hanging may not appear in them.
- Token-shaped strings are now redacted from text artifacts, in addition to the seeded credentials, before the fail-closed scan.
- The artifact name carries the run attempt (`p3-ex-smoke-<run>-<attempt>`), so each re-run keeps its own.

**Measurement protocol.** The owner re-runs only the `p3-ex-smoke` job 5 times, with no workflow change in between, and Element X code stays as it is meanwhile. Results and a proposed fix follow; no fix is applied before the owner rules.

### The push that added the diagnostics (run 47495517842 attempt 1, head 01f887f; not one of the 5)

`check` (91 tests, 91 pass, 0 fail, 0 skipped), `p3-ot-smoke` and `p3-foundation-spike` passed. `p3-ex-smoke` failed at the same step, "chats: not ready within 120 s". Facts from `p3-ex-smoke-47495517842-1`:

- Synapse received the login at 07:46:41.475 and answered 200 in 0.28 s; the TLS front logged the same 200. After it, the app uploaded keys, wrote account data and held 30 s sync long-polls.
- The screen at about 07:48 still shows the sign-in page with a spinner on "Continue".
- KVM in use: yes (4 handles). Emulator: 2 cores, 4016536 kB. Runner: 4 cores, 16366632 kB. Load average after the failure: 0.13; at the moment of failure: 0.18.
- Element searches: 182, median 25 ms, max 37777 ms, 4 over 5 s, all of them after the login tap.

No label and no fix are given yet: that follows the owner's 5 re-runs.

## Element X: the measurement, the plain-http finding and the drop (P3-EX-BUG-001)

### First measurement (run 47495517842, head 01f887f)

| Attempt      | Result | Emulator step | Search median / max |
| ------------ | ------ | ------------- | ------------------- |
| 1 (the push) | fail   | not counted   | 25 ms / 37.8 s      |
| 2            | fail   | 5m28s         | 29 ms / 37.8 s      |
| 3            | pass   | 1m56s         | 24 ms / 0.58 s      |
| 4            | fail   | 4m05s         | 14 ms / 37.8 s      |
| 5            | pass   | 2m02s         | 24 ms / 0.59 s      |
| 6            | fail   | 4m13s         | 24 ms / 37.8 s      |

In every failure Synapse answered the login with 200, uploads and syncs followed, KVM was in use and the emulator was
nearly idle.

### The plain-http finding (TEST BUG in this repo's setup)

In the failed attempts of that run, only discovery and the login went through the https front on 8448. Every later
request reached Synapse directly over plain http on 8008. The harness defaults `SYNAPSE_PUBLIC_BASEURL`, and with it
Synapse's `public_baseurl`, to `http://10.0.2.2:8008`; that the login response hands the app this address is inferred,
the response body is not logged. So the earlier Element X runs, including the counted pass in run 47493519940 (same
configuration; its server logs were not saved), were https only up to the login.

**Fix, to reuse when Element X returns:** `SYNAPSE_PUBLIC_BASEURL=https://10.0.2.2:8448` on the "Harness synapse up"
step. The pinned harness v0.6.16 reads it (`src/config.ts`) and writes it into `public_baseurl`
(`src/adapters/synapse-env.ts`). Commit 2482d39. In all five measured attempts that followed, keys and sync went through
the https front and no app request bypassed it. The hang remained.

### Second measurement (run 47547219586, head cdd71d8, https throughout)

| Attempt      | Result                  | Emulator step | Search median / max | Keys upload / sync 200 (front) |
| ------------ | ----------------------- | ------------- | ------------------- | ------------------------------ |
| 1 (the push) | void: `adb root` failed | not counted   | no searches         | app not launched               |
| 2            | fail                    | 8m50s         | 18 ms / 39.3 s      | 2 / 34                         |
| 3            | fail                    | 8m53s         | 23 ms / 39.8 s      | 2 / 34                         |
| 4            | fail                    | 9m00s         | 25 ms / 39.8 s      | 3 / 34                         |
| 5            | pass                    | 2m02s         | 24 ms / 0.59 s      | 3 / 6                          |
| 6            | fail                    | 8m58s         | 24 ms / 39.8 s      | 3 / 34                         |

The void attempt: `adbd restarting as root` at 17:21:59.523, `adbd` exited with status 1 at 17:21:59.732, then
"device preparation failed: adb root failed". Label ENVIRONMENT; the adb error text was not kept.

Thread stacks were captured in all four failures: the main thread is in `runBlocking` inside the constructor of
`DefaultNotificationChannels`. Excerpt: [p3-ex-bug-001-main-thread-stack.txt](p3-ex-bug-001-main-thread-stack.txt).

### Why those failures took about 10 minutes (TEST BUG, fixed)

WebdriverIO 10.2.0 does not time out a `waitUntil` while its first check is still running. The app was already hung when
the Chats wait began, so the first check ran all ten element searches at about 37.8 s each, about 6.3 minutes of a 120 s
wait. `waitReady` now has its own timer, and a check that outlives its wait no longer logs, clicks or closes anything.
Both behaviours are pinned or held by `src/mobile/ready.test.ts`; the new test failed before the fix.

### Verdict (owner ruling)

7 of 10 counted attempts failed. The hang is recorded as PRODUCT BUG
[P3-EX-BUG-001](../findings/P3-EX-BUG-001-element-x-main-thread-hang-after-login.md), with an unproven mechanism and only this emulator
tried. The Element X lane is dropped from this pull request: the `p3-ex-smoke` job is removed, the spec and helpers stay,
and no pass is claimed for `P3-EX-SMOKE-001`.

### Worst case of the OpenTodo emulator step after the wait fix (no timeout or cap changed)

| Part                                         | Bound                         |
| -------------------------------------------- | ----------------------------- |
| Emulator boot (`emulator-boot-timeout`)      | 300 s                         |
| WebdriverIO command (`timeout` 840 s + 20 s) | 860 s                         |
| Sum of the bounded parts                     | 1160 s of the 1320 s step cap |
| Left for APK install, driver check, scan     | 160 s (seconds when observed) |

Observed OpenTodo emulator steps: 1m36s to 2m03s (runs 47493519940, 47494056503, 47495517842, 47547219586). The APK
install and the driver check have no time limit of their own.

The repo's 10-minute margin is a job rule: 56 minutes minus 45 minutes of step caps leaves 11. The step itself keeps
less than 10 minutes in its worst case, and about 20 minutes in the runs observed.

Inside the test, the OpenTodo wait limits add up to 675 s, and up to 420 s more for the per-step page dumps, above the
660 s mocha timeout, which therefore stays the bound on the test. With the fix, no single wait can overrun its limit
because its first check stalled.
