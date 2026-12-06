# P3 Artefact lane 2 (quick preview, exported entries, data at rest, lock, network, accessibility): evidence

Artefact v3.0.0-beta.11, official unmodified APK, Android emulator API 34 x86_64 in CI. Plan note: [docs/plans/2026-12-06-p3-af-lane2.md](../plans/2026-12-06-p3-af-lane2.md).
Artifacts expire 14 days after their run; the excerpts here are what stays. No secret appears in this file.

## Runs

| Run         | Head      | Kind                                                        | Result                                                                                                                                                                                                                                                                            | Label                             | Note                                                                                                                                                                              |
| ----------- | --------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 47637318033 | `264b0e3` | discovery (uncounted, 1 of 1)                               | all lane 1, OpenTodo, Bitwarden jobs green; discovery h1 and h3 green, h2 red (`RESTORE FAILED: font_scale is 1.0, was unset`); **`check` red**                                                                                                                                   | TEST BUG (two, both mine)         | `check`: `findAapt2` unit test ignored a hard-coded SDK path that exists on the runner. h2: `settings get` answers 1.0 after a delete of an unset value. Both fixed in `9fa3ff6`. |
| 47640904941 | `69db7cf` | counted attempt 1                                           | all other jobs green; 12 of 13 case tests green on their first run (RACE-002 4, MASVS-001 4, MASVS-002, NET-001, A11Y-001 4, A11Y-002 targets 4; LOCK-001 skipped by name); `af-l2-a11y-targets` red: font scale 2.0, Settings                                                    | A11Y-002 font, Settings: TEST BUG | Job times 2m9s to 3m32s.                                                                                                                                                          |
| 47641853186 | `5d6fa69` | counted attempt 2                                           | `af-l2-masvs2` red (MASVS-002, passed in attempt 1); the other lane 2 suites green (NET-001 with its sampler control, A11Y-002 font scale 2.0 now green); the Bitwarden `p3-bw-l1-lock` job was still running when read                                                           | MASVS-002: TEST BUG (race)        | Job times 2m26s to 3m43s.                                                                                                                                                         |
| 47642927636 | `3ec4dfb` | counted attempt 3, the final head                           | all 22 jobs green (every lane 2 suite, lane 1, OpenTodo lane 2, Bitwarden, smokes); PR mergeable, `clean`                                                                                                                                                                         | none                              | Job times 2m17s to 3m28s for the lane 2 suites. LOCK-001 skipped by name.                                                                                                         |
| 47642927636 | `3ec4dfb` | owner re-runs (attempts 2 to 30)                            | the owner re-ran the six lane 2 suites: `af-l2-masvs1`, `masvs2`, `net`, `a11y-names`, `race` ran 6 times each (the original and 5 re-runs), `af-l2-a11y-targets` 5 times (the original and 4 re-runs). Every execution green, no void. The owner ruled "5 of 5 green, void none" |
| 47656493664 | `cecfbc2` | merged head (main merged three times, no test code changed) | all 35 jobs green, including `af-l1-state`; PR mergeable, `clean`                                                                                                                                                                                                                 |

## Budget

Discovery 1 of 1 used. Counted 3 of 5 (47640904941, 47641853186, 47642927636). Owner re-runs 5 of 5 green on 47642927636, voids 0 (two is S5). Extra docs pushes 2 of 2 (`673c6dc` and the push that carries this line).

## Discovery findings (run 47637318033; artifacts `p3-af-l1-af-l2-h1`, `h2`, `h3` `-47637318033`)

**Merged manifest (h1a).** `aapt2 dump xmltree --file AndroidManifest.xml` of the pinned APK: 11 components, **4 exported**: `MainActivity`, `QuickPreviewActivity`, `WidgetPickActivity` (the app's) and
`androidx.profileinstaller.ProfileInstallReceiver` (exported, `permission=android.permission.DUMP`, actions INSTALL_PROFILE, SKIP_FILE, SAVE_PROFILE, BENCHMARK_OPERATION, added by a library).
The owner's ruling expected 3; the merged manifest shows 4, and the allowlist of `P3-AF-MASVS-001` is the 4 (reported at the stop). The receivers `TodoWidget`, `RecentWidget`, `StarredWidget`,
`NoteWidget`, the service and the two providers are not exported. Permissions (badging and `dumpsys package`): `RECORD_AUDIO`, `VIBRATE`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`,
`DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`; flags `[ HAS_CODE ALLOW_CLEAR_USER_DATA ]`, no `ALLOW_BACKUP`.

**Hostile intents (h1b).** 3 activities, plain, oversized, five mistyped: no crash, no ANR, no process death in the log. `MainActivity` (SEND) opens the app; `QuickPreviewActivity` and
`WidgetPickActivity` finish at once (the launcher is the foreground). The oversized extra failed on the SENDER: 64 KiB through `adb shell` ("adb shell failed"), 400 KiB on the host (`spawn E2BIG`),
so the case reads a 100,000-byte extra from a device file. `am start` for the receiver is refused by the system.

**Data at rest (h1c).** Working copy present while open, gone after Discard; `cache/thumbs/<sha>.png`, `files/recent.json`, `files/notes/notes.json` remain (P3-AF-FIND-001). `Groups: 9997 20141 50141`
(no 3003); 8 sockets in the fd table. The socket sampling used a uid of -1 (`dumpsys package` has no `userId=`: the case reads the uid from `/proc/<pid>/status`, `Uid: 10141`) and so saw no row:
the NET-001 measurement is first made by the case. No route to remove a Recent entry was found (the long-press target by title text matched nothing on home).

**Accessibility (h2).** Four screens reached: home, Create sheet, Settings (`More options` then `Settings`), viewer. Measured misses: 2 unnamed (the Create sheet's full-screen scrim, an unlabelled switch in
Settings), 8 named targets below 48 dp (four home tabs 46 dp high, the viewer's `Back` 42 wide and `Draw` 35 wide, plus stale home nodes under the viewer that the case scopes out). Font scale 2.0:
nothing outside the display. Settings, how reached: `More options` menu `Today | Thought of the day | Files | Tools | Import audio | Settings`. Proposed finding P3-AF-BUG-003 (stop S1).

**Quick Preview from a caller (h3b).** DocumentsUI ("Files"), `Open with` (via `More options`), the chooser lists `Artefact`, the card (`More options`, `Close`, `Open in Artefact`, `Open`). The stack:
`QuickPreviewActivity` Hist #1 in the SAME task as `FilesActivity` (task 11); `Open` resumes `MainActivity` of the app's own task (10); Back returns to `FilesActivity`. Recents lists `Artefact`, `Files`.

**Recents with no lock (h3a).** The card region is not blank (non-background fraction 0.2850); no `FLAG_SECURE`/`setRecentsScreenshotEnabled` at the tag (P3-AF-OBS-001).

## Counted attempt 1 (run 47640904941, head `69db7cf`, main `3835316` merged)

- **RACE-002: green (4 of 4).** Observation: after Home and Recents the resumed activity is `QuickPreviewActivity` in task 14.
- **MASVS-001: green (4 of 4).** The exported set equals the 4-entry allowlist; the three activities took plain, 100,000-byte, and mistyped extras (and `appWidgetId`) with no crash, ANR or death in the log.
- **MASVS-002: green.** Flags `HAS_CODE ALLOW_CLEAR_USER_DATA`; after close 7 files, no working copy, no plaintext of the typed or the PDF text; leftovers: `cache/thumbs/<sha>.png` (2,824 bytes) and `files/notes/notes.json`.
- **LOCK-001: skipped by name** (`namedSkip`), reported by the runner as pending.
- **NET-001: green, but 0 socket rows of the app's uid 10141 in any sample** (uid from `/proc/<pid>/status`, groups `9997 20141 50141`). An empty answer needs a positive control, so the next push adds one:
  the sampler must see sockets of some uid, or the case fails.
- **A11Y-001: green (4 of 4)** with the two unnamed entries of P3-AF-BUG-003 reproduced. **A11Y-002 targets: green (4 of 4)**, the six small-target entries reproduced (All 63x46, Notes 86x46, To-Do 90x46, PDFs 31x46, Back 42x48, Draw 35x60).
- **A11Y-002 font scale 2.0, Settings: red, TEST BUG.** `Settings: not ready within 6 s`: the screen WAS reached (the failure page source shows `Settings`, `LOOK & FEEL`, ..., `Haptic feedback`), but my readiness marker
  `PERSONALIZATION` is below the fold at font scale 2.0. Fix: the marker is `LOOK & FEEL`, present at both scales. The other three screens passed at scale 2.0 (nothing outside the display).

## Counted attempt 2 (run 47641853186, head `5d6fa69`)

- **A11Y-002 font scale 2.0: green** with the `LOOK & FEEL` marker. **NET-001: green with the sampler control** (the control line in `run/actions.log` gives the total rows seen).
- **MASVS-002: red, TEST BUG (a race), root cause from the failure page source.** `the read-only dialog: not ready within 6 s`; the page source is the VIEWER with its toolbar (`Edit PDF`, `Comment`, ...): `Back` was
  pressed right after `Done` and swallowed by the transition (discovery pressed it 3.5 s later). It passed in attempt 1 and failed here: the same code. Fix: wait for the viewer toolbar after `Done`, as KILL-002 does.
- Main moved (`b4c1705`, OpenTodo lane 2 merged). The merge conflicted in `README.md` and `.github/workflows/pr.yml` (both sides appended rows and jobs); resolved additively: the pass table keeps their rows and adds
  the Artefact lane 2 rows, `pr.yml` is main's with the two lane 2 jobs appended. `p3-af-smoke` is byte-identical to main's.

## Counted attempt 3 (run 47642927636, head `3ec4dfb`): green

All lane 2 case tests green: RACE-002 (4), MASVS-001 (4), MASVS-002 (with the toolbar wait), NET-001 (with the sampler control), A11Y-001 (4, the two BUG-003 unnamed entries reproduced), A11Y-002 targets (4) and font
scale 2.0 (4); LOCK-001 skipped by name. The PR is mergeable (`clean`) after the merge of main. This is the head the owner re-runs apply to (the docs push after it changes no code).

## Margins (rule 11)

| Check                              | Value                                                                                                                                             |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Worst measured lane 2 job          | 3m43s (`af-l2-a11y-targets`, attempt 2); against the 22 min emulator step cap: far under                                                          |
| Job: timeout 48 minus step caps 37 | 11 min, at least 10                                                                                                                               |
| Suite wait-limit sums (worst case) | MASVS-001 318, MASVS-002 150 + 112, NET-001 150 + 96, RACE-002 430, A11Y-001 308, A11Y-002 616: all at or below 720 s; per test at or below 120 s |

## Owner ruling at stop S1 (6 Dec 2026)

P3-AF-BUG-003 accepted with the padding check (no padding to 48 dp in the source, tabs are an explicit `GlassChip(height = 46.dp)`, unchanged at `40fd78e`; recorded in the finding). The 4-component
allowlist of MASVS-001 is the merged manifest's, with the library receiver logged as an observation.

## Plan corrections

1. The merged manifest exports four components, not five (plan) or three (owner's ruling): the fourth is a library receiver guarded by `DUMP`.
2. LOCK-001 is a `namedSkip` (owner ruling): no app lock at the pin.
3. MASVS-002's "removal from Recent" clause is not checked (no route found).
4. RACE-002's caller is DocumentsUI, reached through `Open with`.

## Found, not fixed

Already known (lane 1): the 840 s cap, the Downloads fallback, the spike evidence correction, the foreground wait before a page-source dump, the shared open route, the smoke's crash classifier,
the STATE-001 crash (1 of 5 runs), the `Save as` HTML naming. New: the library receiver `ProfileInstallReceiver` is exported (guarded by `DUMP`); whether it is wanted is upstream's call.

## Owner re-runs (run 47642927636)

5 of 5 green, void none (owner's count, the original run included). Per suite, from the GitHub job records of attempts 1 to 30 (distinct start times): masvs1, masvs2, net, a11y-names and race 6 executions each, a11y-targets 5. 61 distinct job executions in the run, all `success`. `af-l1-state` was not re-run (1 execution, green).

## The STATE-001 crash seen again (lane 1, not part of lane 2)

`p3-af-l1-edit (af-l1-state)` failed on 3 of about 28 completed runs checked (47615716393, 47644013449, 47644622243), about 10 %; green on the others, including the final head 47656493664. Every time the app process dies with
`IllegalStateException: Underflow in restore - more restores than saves` at `Canvas.restore(Canvas.java:647)` on the main thread, in a draw pass (`ViewGroup.dispatchGetDisplayList` to the app's Compose layers; the stack is R8-obfuscated).
It comes within about a second of the page tap for `Add text`, when the text box appears and the soft keyboard is requested. How the test reports it depends on the timing: crash before the field is found, "one edit field after the page tap: not ready within 6 s" (47644622243);
crash after typing, "the text box does not hold the typed text before the rotation" (47644013449, 47615716393). Crash times: 06:04:34 (pid 2545), 11:55:25 (pid 2527), 11:40:55 (pid 2539). Unlabelled, not under `expectDefect()`: a flaky suspected product bug, rate unmeasured.
The other cases that use the same page tap (SMOKE-002, STATE-002, MASVS-002, NET-001) were green in those runs; whether they ever crash is not checked. Open ruling: measure the rate with a discovery job, or file it.

## RACE-002 timing failures on the docs-only head (run 47658894454)

Head `7015154` (docs only after the green `cecfbc2`): `af-l2-race` failed twice with different sequences, both timing in the test, not the product. Attempt 1: the Recents sequence found no `Files` card within 8 s, the screen was the launcher home (`com.android.launcher3`), no crash, the three other sequences green.
Attempt 2: the Close sequence failed with "Quick Preview is still in the stack after Close": the logcat shows the CLOSE transition at 14:22:09.79 and the preview's window removed 70 ms later, the caller on screen, no crash; the test checked the stack once, while the preview was still listed as finishing. The stack was not saved at the time, so the listed state is inferred, not seen.
The job had passed 6 of 6 executions before: 2 failures in about 8 executions. Fix (owner approved): wait up to 8 s for the preview to leave the stack (still a failure if it stays), wait for the launcher to be resumed before the Recents key, save the stack when a sequence fails. Owner re-runs of the fixed head are still to be recorded.
