# P3 Artefact lane 1 (edit, hostile files, process death): evidence

Artefact v3.0.0-beta.11, official unmodified APK, Android emulator API 34 x86_64 in CI. Plan note:
[docs/plans/2026-12-06-p3-af-lane1.md](../plans/2026-12-06-p3-af-lane1.md). Artifacts expire 14 days after their run; the
excerpts here are what stays. No secret appears in this file.

## Runs

| Run         | Head      | Kind                                                              | Result                                                                                                                                                                                                  | Label                                                           | Note                                                                                                                                                                                                                               |
| ----------- | --------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 47577404859 | `43a0c55` | discovery (uncounted, 1 of 1)                                     | check, p3-af-smoke, p3-ot-smoke, p3-bw-spike, p3-foundation-spike green; discovery d1, d2, d4, d5 green, d3 red                                                                                         | TEST BUG (discovery code, d3)                                   | Five discovery suites on five runners. d3 failed at its last line: `pidof` exits non-zero when the app is gone and `adb` reports that as a failure. Findings below.                                                                |
| 47578704451 | `fc1401c` | counted attempt 1                                                 | file group: 6 of 7 suites green (pdf, docx, xlsx, pptx pickers 5 of 5 each; routes-a, routes-b 12 of 12 each); `af-l1-file-big` 1 passing, 2 failing                                                    | see below                                                       | Job times 2m45s to 3m48s; spec times 1m01s to 1m38s; the other jobs of the run (check, smoke, ot, bw) green.                                                                                                                       |
| 47579279909 | `698f4c2` | counted attempt 2                                                 | file group: 6 of 7 suites green again (same 44 picker and route cases); `af-l1-file-big`: pages passed, 16 MiB red, 64 MiB red                                                                          | 16 MiB: TEST BUG (limit); 64 MiB: PRODUCT BUG (proposed, S1)    | Job times 2m19s to 3m18s. The events buffer gave the cause of the 64 MiB death.                                                                                                                                                    |
| 47612285793 | `9f512ab` | second discovery (uncounted, owner ruling) + known-bug run 1 of 3 | all 14 jobs green; `af-l1-file-big` 4 passing (the known-bug test passed as an expected failure: the app died at 8.2 s, lmkd `killinfo` for pid 3265 in the events buffer)                              | none                                                            | The push also ran the file group; its results are recorded, not counted against the lane. Discovery e1, e2, e3 in the plan note.                                                                                                   |
| 47613169141 | `a931b6e` | counted attempt 3                                                 | file group: 6 of 7 suites green, `af-l1-file-big` red on one case only (the known-bug test passed as an expected failure); edit group: `af-l1-state` green, `af-l1-race` red (2 of 2), `af-l1-kill` red | RACE-001 and KILL-002: TEST BUG; 16 MiB: see below              | Job times 2m10s to 4m28s.                                                                                                                                                                                                          |
| 47613760281 | `f42a939` | counted attempt 4                                                 | file group 7 of 7 suites green (16 MiB green at 27.0 s; known-bug run 3 of 3); edit group: `af-l1-state` green, `af-l1-kill` green (2 of 2), `af-l1-race` red (2 of 2)                                  | RACE-001: PRODUCT BUG (proposed, S1)                            | Job times 1m52s to 3m14s.                                                                                                                                                                                                          |
| 47614760435 | `6ae445e` | third discovery (uncounted, owner ruling) + BUG-002 observation 2 | all 17 jobs green (known-bug tests for BUG-001 and BUG-002 passed as expected failures; fairness `usable=true`)                                                                                         | none                                                            | Findings in the plan note ("Third discovery"). Job times 1m56s to 5m14s.                                                                                                                                                           |
| 47615716393 | `5653072` | counted attempt 5 (the last)                                      | 18 of 19 case suites green; `af-l1-state` red (both specs)                                                                                                                                              | STATE-001: PRODUCT BUG (SUSPECTED, flaky) ; STATE-002: TEST BUG | Stop and escalate (owner ruling); nothing pushed after it.                                                                                                                                                                         |
| 47620614048 | `4c4c8e9` | owner-approved extra push (option 1), the final head              | all 19 jobs green; the labelled expected failures passed (BUG-001 known-bug run 6, BUG-002 known-bug run 4); `Canvas.restore` signature absent (0 matches in the crash and events buffers)              | none                                                            | STATE-002 green: after the polled `am kill` the app came back to its home screen, typed text absent, kept PDF valid. KILL-001 green, killed 63 ms after the tap, window `inside`. 8 MiB opened at 11.0 s. Job times 2m19s to 4m3s. |

## Budget

Discovery 1 of 1 used (a second only if the first died of an ENVIRONMENT or CI cause before it probed anything: it did not).
Counted 5 of 5 used (runs 47578704451, 47579279909, 47613169141, 47613760281, 47615716393). Attempt 5 had a TEST BUG red (STATE-002): stop and escalate, nothing pushed after it. Third discovery (uncounted, owner ruling): run 47614760435, done. Second discovery (owner ruling, uncounted, edit flows
only): run 47612285793, done. Voids 0 (two is S5). Extra docs pushes 0 of 2.

## Checks

- `npm run check` before the first push: `# tests 212`, `# pass 212`, `# fail 0`, `# skipped 0`.
- actionlint 1.7.12 (downloaded from the release page): no findings on `.github/workflows/pr.yml`.

## Decisions applied

Defaults of the build prompt (D1 to D19), unchanged so far. Suites `af-l1-d1` to `af-l1-d5` are the temporary discovery
suites (one per runner, a matrix of one job, `continue-on-error`); `P3_LANE: artefact` in the emulator step decides the lane
(`src/mobile/artefact/lane-suites.test.ts`).

## Discovery findings (run 47577404859; artifacts `p3-af-l1-af-l1-d1` to `d5-47577404859`, 14 days)

Emulator API 34, 320x640 at 160 dpi, 5.7 GB free on /sdcard, `adb root` ok on attempt 1 in every suite. Each suite 2 to 6 minutes.

**Picker route, every format (d1, d2).** The route of the smoke works for any file name: the file is on the first Recent
screen of DocumentsUI, including a zero-byte file (listed as `0 B`) and a 64 MiB file. Click to viewer or error took about 3 s.
All 20 variants: process alive, no crash or ANR classified, source hash unchanged.

| Format | valid                                                                                   | truncated (50 %)                           | zero-byte | wrong type                  | oversized (64 MiB) |
| ------ | --------------------------------------------------------------------------------------- | ------------------------------------------ | --------- | --------------------------- | ------------------ |
| pdf    | viewer `Page 1 of 1`, tools Edit PDF, Comment, Highlight, Draw, Fill & Sign, More tools | **viewer opens** (the cut PDF is repaired) | error A   | DOCX bytes: document viewer | viewer             |
| docx   | viewer `Page 1 of 1`, entries Edit PDF, Read aloud, Export as PDF, Save as, Print       | error A                                    | error A   | PDF bytes: PDF viewer       | viewer             |
| xlsx   | viewer, title above `Sheet1`, entries Undo, Redo, Export as PDF, Save as, Print, Share  | error B                                    | error A   | PDF bytes: PDF viewer       | viewer (`Sheet1`)  |
| pptx   | viewer `Page 1 of 1`, entries Present, Read aloud, Export as PDF, Save as, Print        | error C                                    | error A   | PDF bytes: PDF viewer       | viewer             |

- Error A (text, in a transient window of its own, visible 3 s after the click): `the file is not a readable PDF: no readable page
tree or cross-reference data was found`. Error B: `We can't open '<name>': the file is not a valid zip package: invalid Zip archive:
Could not find EOCD`. Error C: `not a PPTX file: invalid Zip archive: Could not find EOCD`. Dumps `run/*-3s.xml` of d1 and d2.
- The app decides the type by content, not by the extension. A zero-byte `.docx` or `.xlsx` gets the PDF message.
- The viewer title is the file name without the extension, directly above `Page 1 of 1` or `Sheet1` (xlsx: `[78,36][192,55]` over
  `[78,55][110,69]`, the same geometry as the smoke marker).

**Intent routes (d5).** All 24 starts (valid and truncated of every format, explicit Quick Preview with `content://`, implicit
`content://` VIEW, explicit `file://`) end on the refusal screen `This one won't open`: `Artefact can't open this file any more...`
for `content://`, `open failed: EACCES (Permission denied)` for `file://`. Process alive, hash unchanged, no crash. The cause of the
refusal is not found (the `am start` caller cannot give the app a grant the app accepts, or an app rule); it applies to valid files
too, so it says nothing about parsing. Nothing is pinned beyond "refused".

**Big files (d3, second test).** A 5,000-page PDF (788,255 bytes) opened to `Page 1 of 5000` (screenshot
`run/004-d3b-03-pdf-5000-pages.png`). A DOCX of 228,783 bytes that inflates to 64 MiB: the app left the screen (the launcher was the
foreground package from the first sample, about 5.6 s) and its process was gone at the check. **No logcat was kept for it**
(my harness threw at the pid check before the dump), so the cause is unknown: PRODUCT BUG (SUSPECTED) only, not labelled. The
FILE-002 spec takes the log at once and a 16 MiB control.

**Picker navigation (d5, D12).** Not needed: Recent lists every file. For the record, `Show roots` (description) then `Downloads`
reaches the folder listing (`d5picker-picker-after-Downloads.json`). Added to the BACKLOG note only if a case needs it.

**Device facts (d5).** `am send-trim-memory` levels: `HIDDEN|RUNNING_MODERATE|BACKGROUND|RUNNING_LOW|MODERATE|RUNNING_CRITICAL|COMPLETE`;
rotation `accelerometer_rotation 1`, `user_rotation 0`; `font_scale` unset; `dumpsys package` saved (`d5-dumpsys-package.txt`) for lane 2.

**Editor and write-back (D5): NOT SETTLED by this run.** d3 and d4 looked for an edit control among the _clickable_ nodes, and
the Compose labels are not flagged clickable (`Edit PDF` is on screen but not in the clickable list), so the DOCX edit flow was
never entered; d4 tapped `Edit PDF` and `Comment` by name and a later step hit a strict-mode error with two `EditText` nodes. What
was seen: the PDF viewer's `Edit PDF` opens a bar with `Done`, `Edit PDF`, `Organize pages`, `Add text`, `Add image`; `Comment` first
asks `Your name on comments` (`Your name`, `Skip`, `Save`), then offers `Text comment` and `Voice comment`; the file timeline sampled
about every 140 ms (533 samples in 75 s) and showed the working copy appear under `files/Documents/<hash>/<name>` 3.3 s after the
open, the picked file unchanged, and no new MediaStore row (`d4-mediastore-diff.json`: only the placed file). No text was typed into
a DOCX, nothing was saved, and no kill point exists yet. The discovery budget (1, never a second for a code cause) is spent, so the
edit group (P3-AF-SMOKE-002, STATE-001, STATE-002, RACE-001, KILL-001, KILL-002) has no frozen route: see the stop report.

## Counted attempt 1 (run 47578704451, head `fc1401c`)

Artifacts `p3-af-l1-af-l1-<suite>-47578704451`. `adb root` ok on attempt 1 in every suite (0 void).

- **P3-AF-FILE-001: all 20 picker variants and all 24 route variants passed** on this head, as pinned from the discovery run. Pickers: pdf
  1m06.8s, docx 1m10.4s, xlsx 1m00.7s, pptx 1m10.7s of spec time for 5 cases each. Routes: 1m37.9s and 1m10.1s for 12 cases each
  (`run/actions.log`: `refusal screen shown` on every route, valid or truncated).
- **P3-AF-FILE-002 `pdf-5000-pages`: passed.** 788,255 bytes, viewer `Page 1 of 5000` after 4.9 s, process alive, no crash.
- **P3-AF-FILE-002 `docx-bomb-16MiB`: red, TEST BUG.** The spec accepted the page-count text `Page 1 of 1` and `Page 1 of 5000` only. The
  viewer was up (`run/fail-docx-bomb-16MiB.png`: header `Page 1 of 7804`, the text of the document on the page; `run/fail-docx-bomb-16MiB.xml`),
  57,922 bytes zipped, so the case saw "no viewer and no known error text" after 28.9 s. Fix: any `Page 1 of <n>` counts as the viewer marker
  (`classifyOutcome`, unit tests).
- **P3-AF-FILE-002 `docx-bomb-64MiB`: red, PRODUCT BUG (SUSPECTED).** The app process was gone 13.3 s after the open (`run/actions.log`:
  `the app process died`), the second time it was observed (the first: discovery run 47577404859, a 228,783-byte file in both runs, same
  generator). The cause is still not read: the main log kept only the last 500 lines and the Appium page-source polling fills the buffer
  (`logcat-docx-bomb-64MiB.txt` is 499 lines of `appium : The following child nodes...`; the failure folder log has no line with the package name). That
  is a second, **TEST BUG in the evidence capture** and is fixed first: the specs now clear every buffer (`logcat -b all -c`, the events buffer
  survives `-c` otherwise) and read the crash and events buffers, which the polling does not flood (`events-crash-<case>.txt`). The case is not changed
  and stays red until the cause is in a log. A death that the log attributes to the app is then S1 with `P3-AF-BUG-001`.

## Counted attempt 2 (run 47579279909, head `698f4c2`)

- Same result for the 44 picker and route cases (all green again: no flake across two heads), `adb root` ok on attempt 1 (0 void).
- **`docx-bomb-16MiB`: red, TEST BUG (wrong limit), root cause measured.** The page-count marker was fixed and the viewer was still not up at
  28.4 s: `run/fail-docx-bomb-16MiB.png` shows the home screen with a loading indicator and the document in Recent; in attempt 1 the viewer
  (`Page 1 of 7804`) was up a moment after the same 28.9 s. So the open takes about 30 s, and the 25 s bound was my guess. Fix: bound 50 s,
  and a 91 to 116 s wait budget per case (below).
- **`docx-bomb-64MiB`: red, PRODUCT BUG (proposed).** Died after 9.4 s. The events buffer names the cause: `am_low_memory` 15 to 10, lmkd
  `killinfo` for the app (oom_score_adj 0, kill reason 3), `am_proc_died` for `com.chethan616.clearpdf`
  ([docs/findings/P3-AF-BUG-001-docx-inflation-memory-kill.md](../findings/P3-AF-BUG-001-docx-inflation-memory-kill.md)). Three of three
  runs. Stop S1: the known-bug test and its guard are written and committed, **not pushed**.

## Margins so far (rule 11)

| Check                                | Value                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------------- |
| Worst measured job                   | 3m48s (`af-l1-file-routes-a`, attempt 1); worst measured spec 1m38s                   |
| Emulator step against the 22 min cap | far under (the job is under 4 min in total)                                           |
| Job: timeout 48 minus step caps 37   | 11 min, at least 10                                                                   |
| Suite wait limits (sum), worst case  | pickers 150 + 5 x 106 = 680; routes 150 + 12 x 35 = 570; big 539; all at or below 720 |
| Measured suite time against 420 s    | 61 to 98 s of spec time                                                               |

## Owner re-runs on the final head (6 Dec 2026)

**5 of 5 green on run 47620614048, head `4c4c8e9`, void none** (owner report; every case job of the lane, 11 suites: `af-l1-file-pdf`, `-docx`, `-xlsx`, `-pptx`, `-routes-a`, `-routes-b`, `-big`,
`af-l1-state`, `-race`, `-kill`, `-smoke`). The two known-bug tests passed as expected failures in each. No `CRASH SIGNATURE PRESENT` line was reported. The README rows say
"47620614048 (5 of 5 owner re-runs on head 4c4c8e9)". Job ids and per-re-run times were not given to the build session and are not written here.

## Known-bug runs (P3-AF-BUG-001 as an expected failure; closeout needs three)

| #   | Run         | Head      | Result                                                                                              |
| --- | ----------- | --------- | --------------------------------------------------------------------------------------------------- |
| 1   | 47612285793 | `9f512ab` | guard test passed; known-bug test passed as an expected failure (died 8.2 s; guard run died 13.1 s) |
| 2   | to come     |           |                                                                                                     |
| 3   | to come     |           |                                                                                                     |

Any run in which the test does not reproduce stops the work and is escalated.

## Counted attempt 3 (run 47613169141, head `a931b6e`)

- **P3-AF-STATE-001: green** (first run; text kept once after landscape and back).
- **P3-AF-RACE-001: red twice in one run, TEST BUG.** `Export as PDF on screen: not ready within 8 s`. The failure page source
  (`run/fail-race-001-*.xml`) has `Export as PDF` on screen: the spec searched by exact text only, and the label is a content description there. Fix: find it by
  name, text or description (`waitForName`). Same helper the discovery used.
- **P3-AF-KILL-002: red, TEST BUG.** `"Draw freeform" on screen: not ready within 6 s`. The failure page source (`run/fail-kill-002.xml`) is the `Your name on comments`
  prompt (`Your name`, `Skip`, `Save`): on a fresh install the first annotation tool asks for the name (in discovery the name was already set by the Comment probe). Fix:
  type a name and `Save`, as the discovery's comment flow did. The case is also split in two (kill, then reopen) because two picker routes in one case exceeded 120 s of wait limits.
- **P3-AF-FILE-002 `docx-bomb-16MiB`: red, third counted run.** `neither the viewer nor a known refusal within 55 s (59.2 s so far)`. The failure folder
  (`failure-*16MiB*/top.txt`, `thread-stacks.txt`): the app is alive, `RES 1.7G`, its `DefaultDispatch` thread at 93.9 % CPU with 53.95 s of CPU time, the guest at 3,614,516K used of
  4,016,524K; `run/fail-bomb16.png` shows the home screen with a loading indicator. So the 16 MiB open is memory-heavy and CPU-bound, and its time has a heavy tail: 24 to 29 s in
  four runs, more than 59 s in this one. The 55 s bound was derived from four measurements and is already contradicted: no bound can be justified from these data. Not changed;
  escalated in the stop report. No product claim is made for it (it did not die).

## Counted attempt 4 (run 47613760281, head `f42a939`)

- **P3-AF-KILL-002: green** (both cases: killed right after `Done`, the picked PDF unchanged and every kept PDF valid; the same PDF opens again). The name prompt appeared on first use
  and was handled.
- **P3-AF-STATE-001: green** (second run).
- **P3-AF-FILE-002:** all four tests green. `docx-bomb-16MiB` opened at 27.0 s: so across five runs it opened four times (24 to 29 s) and was still loading at 59.2 s once, which is
  flaky, not red by a fixed bound. The known-bug test passed as an expected failure for the third time (died at 6.2 s).
- **P3-AF-RACE-001: red in both variants, PRODUCT BUG (proposed).** Two PDFs in each (`<title>.pdf`, `<title> (1).pdf`):
  [docs/findings/P3-AF-BUG-002-double-export-two-files.md](../findings/P3-AF-BUG-002-double-export-two-files.md). The known-bug test and its guard test are written and committed, not pushed.

## BUG-002 known-bug runs

| #   | Run               | Result                                                                                                              |
| --- | ----------------- | ------------------------------------------------------------------------------------------------------------------- |
| 1   | 47613760281       | two files in both variants (unwrapped assertion failed; the finding's first observation)                            |
| 2   | 47614760435       | two files in both variants, known-bug tests passed as expected failures; guard tests passed; fairness `usable=true` |
| 3   | counted attempt 5 | to come                                                                                                             |

## Counted attempt 5 (run 47615716393, head `5653072`, after merging main `75295db`)

Main had advanced (the OpenTodo lane 1 merge); the merge was purely additive (README table, BACKLOG, `wdio.conf.ts` suite lines kept from both sides) and `p3-af-smoke` is byte-identical to main's.
All other jobs, OpenTodo's four included, were green.

- **P3-AF-SMOKE-002: green.** The field read `ARTEFACT LANE ONEp3afedited`; `Save as` wrote `...smoke-002-edit (1).docx`; valid zip with both texts; the picked file unchanged.
- **P3-AF-KILL-001: green** (re-targeted: kill during Export as PDF; mid-write not proven, export about 30 ms). Killed 30 ms after the tap, kill window `inside` (5 samples); the one visible output `...kill-001-kill.pdf` was 8,031 bytes and a valid PDF; source unchanged.
- **P3-AF-KILL-002: green** (both cases). **P3-AF-RACE-001:** all four tests green (known-bug tests passed as expected failures: known-bug run 3; fairness `usable=true`). **P3-AF-FILE-002:** all four green,
  the 8 MiB control opened at 9.8 s (bound 30 s); the 64 MiB known-bug test passed as an expected failure (died at 6.5 s): known-bug run 5.
- **P3-AF-STATE-001: red, a crash of the app, PRODUCT BUG (SUSPECTED, flaky: 1 of 4 runs).** After typing into the `Add text` box (before the rotation) the page source was the launcher: the process
  had died. `run/events-crash-state-001.txt`: `FATAL EXCEPTION: main`, `java.lang.IllegalStateException: Underflow in restore - more restores than saves` at `android.graphics.Canvas.restore(Canvas.java:647)`,
  called from R8-obfuscated frames (`t3.l`, `b31.d`, `wk1.t1`, `s21.P1`, ...: a Compose draw pass), `am_crash` and `am_proc_died` for `com.chethan616.clearpdf`, 06:04:34.27, right after the spec's
  `FindElements` for `android.widget.EditText` that follows `setValue`. The same case passed in runs 47613169141, 47613760281 and 47614760435 with the same route, so it is intermittent. Per the standing rules a
  flaky suspected product bug is never put under `expectedDefect()`; it is annotated here and on the BACKLOG, and the case's status is for the owner to rule. Not labelled a bug and not reported.
- **P3-AF-STATE-002: red, TEST BUG.** `the process to be gone: not ready within 6 s`. After `Home` the spec waited for the package to change and ran `am kill` at once; `am kill` only ends a process the system
  considers cached, and in discovery (run 47614760435, g3b) it ran 3 s after `Home` and the process was gone. So the process was still alive 6 s later: the kill was a no-op. Proposed fix (not applied, no push is
  left): after `Home`, poll until the process is cached (for example `dumpsys activity processes` shows it as `cch`, or `am kill` followed by a bounded wait on `pidof`, repeated each second up to 15 s as a
  polled signal and not a blind retry), then continue. Untested.

## Owner ruling after stop S3: option 1, one extra push (owner-approved exception to the attempt-5 cap)

- STATE-002: after Home the spec polls once per second for up to 15 s: `am kill`, then a `pidof` probe that keeps its exit status (`probeProcess` and `isAlive` in `src/mobile/artefact/process-death.ts`;
  exit 0 with a pid is alive, exit 1 is gone, any other exit throws; unit tests for 0, 1 and other exits). `pidOf` is built on it, so the same `pidof` exit-1 bug that threw in the first discovery
  (run 47577404859) and that the Bitwarden lane hit cannot hide a missing `pidof` (127) as "gone". Still alive after 15 s: a labelled `ENVIRONMENT:` error. Never `force-stop`.
- STATE-001: the crash stays unlabelled, no `expectDefect`, a flaky suspected product bug. On any failure of STATE-001 or STATE-002 the specs save the WHOLE main log and the WHOLE crash and events
  buffers (`logcat-state-00N-full.txt`, `events-crash-state-00N-full.txt`) and log `CRASH SIGNATURE PRESENT` when the `Canvas.restore` underflow is in them (`canvasRestoreUnderflow`, unit-tested).
  A repeat is recorded (run, attempt, buffer) and reported at S4a, not retried away.
- KILL-001 wording: "kill during Export as PDF; mid-write not proven (export about 30 ms)" (README row, this file, the plan note).
- The `Save as` HTML result (`<title>.html.pdf` with HTML content) stays a BACKLOG candidate; no label in this PR.
- This push carries `0b2a272` and the fix; one watch; no further push.

## 8 MiB control (replaces the 16 MiB one)

Three opens in run 47614760435 (g3a), case clock: 11.421, 11.343, 11.131 s; after the picker returned 8.908, 8.407, 8.357 s; RES 1.1 to 1.2 GB; max over median 1.007 (below 2): no heavy
tail. Bound 30 s = worst 11.4 s plus 18.6 s of margin; a test assertion bound, no CI timeout changed.

## 16 MiB open time (bound of `docx-bomb-16MiB`, removed)

Case clock (starts before the picker route): viewer at 27.9 s (47612285793); not yet at 28.4 s (47579279909); up in the capture taken about 2 s after 28.9 s
(47578704451). After the picker returned: 25.9, 24.8, 24.0 s (three opens, 47612285793 e3a). Worst measured about 31 s; bound 55 s, margin 24 s. **Contradicted by run 47613169141: not up at 59.2 s (see above).**

## Source reading (tag v3.0.0-beta.11, read-only clone, 6 Dec 2026)

- Three exported components, not the plan's five: `.MainActivity`, `.preview.QuickPreviewActivity`,
  `.widget.WidgetPickActivity` (`android/app/src/main/AndroidManifest.xml`). Lane 2 confirms against the installed APK.
- `DocumentFiles.writeBack` opens the source with `openOutputStream(uri, "wt")` and copies over it: truncate then write,
  not atomic (`engine/DocumentFiles.kt`). `AppViewModel.save` writes back only when the source is `content://` and
  `doc.writable`; `canWrite` is false for media documents, which is what the picker's Recent lists. So the picked file may
  never be written back. Unverified on the device; discovery d3 and d4 settle it.
- No app lock and no recents-screenshot code found at the tag (lane 2, LOCK-001).

## Closeout notes

- Commit `6014ea3` ("test: add the artefact outcome and death classifiers") also deleted the first discovery specs (`git rm` was staged when it was made); its message does not say so. Not amended.
- The push of the first known-bug test (`9f512ab`) also ran the file group while serving as the second discovery run; counted as known-bug run 1, not against the lane.

## Found, not fixed

- **The Appium page-source polling floods the main log buffer** (about 400 `appium : The following child nodes` lines in a few seconds,
  run 47578704451), so a crash or kill that happened a few seconds earlier can be gone from `logcat -d`. The smoke's crash classifier
  reads only that buffer. Proposed PR: `test: read the crash and events log buffers in the artefact smoke`.

- Already known (F16): the 840 s cap versus the 22 minute step cap; the Downloads fallback for the picker route; the spike
  evidence correction; the foreground wait before a page-source dump; the smoke and the case specs duplicate the open route
  (`refactor: share the artefact open route between the smoke and the case specs`).
