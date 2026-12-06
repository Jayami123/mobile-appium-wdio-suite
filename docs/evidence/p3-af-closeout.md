# P3 Artefact closeout

Scope: Artefact only (plan v2, 16 cases `P3-AF-*`: the smoke PR #10, lane 1 PR #15, lane 2 PR #18, all merged). Backend: none (Artefact requests no `INTERNET`). Artefact v3.0.0-beta.11, `com.chethan616.clearpdf`, official unmodified APK.

## Result

15 of 16 cases pass: 13 green, and 2 green with a labelled expected failure of a product bug (FILE-002 for P3-AF-BUG-001, RACE-001 for P3-AF-BUG-002). 1 is skipped by name (LOCK-001: no app lock at the pinned tag). No case is skipped silently. Every id appears below once: 16 rows, no missing id, no extra case id (checked against the README table, the specs and both plans; the other `P3-AF-` ids are findings: BUG-001, BUG-002, BUG-003, OBS-001, OBS-002, FIND-001).

| #   | Case            | Result                                                    | Runs                                                                  | Note                                                                                                       |
| --- | --------------- | --------------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 1   | P3-AF-SMOKE-001 | green                                                     | 47566034207 (6 green jobs on head 9053edc)                            | smoke                                                                                                      |
| 2   | P3-AF-SMOKE-002 | green                                                     | 47620614048 (5 of 5 on 4c4c8e9)                                       | lane 1                                                                                                     |
| 3   | P3-AF-FILE-001  | green                                                     | 47620614048 (5 of 5 on 4c4c8e9)                                       | 20 picker variants and 24 intent routes                                                                    |
| 4   | P3-AF-FILE-002  | green, 64 MiB DOCX as expected failure of P3-AF-BUG-001   | 47620614048 (5 of 5 on 4c4c8e9)                                       | the 16 MiB control was removed (owner ruling), an 8 MiB control replaced it                                |
| 5   | P3-AF-KILL-001  | green (limit)                                             | 47620614048 (5 of 5 on 4c4c8e9)                                       | mid-write not proven: the export takes about 30 ms; a kill during `Export as PDF` leaves no invalid output |
| 6   | P3-AF-KILL-002  | green                                                     | 47620614048 (5 of 5 on 4c4c8e9)                                       |                                                                                                            |
| 7   | P3-AF-STATE-001 | green (flaky, see below)                                  | 47620614048 (5 of 5 on 4c4c8e9)                                       | an intermittent app crash on the `Add text` tap, unlabelled                                                |
| 8   | P3-AF-STATE-002 | green (design pin)                                        | 47620614048 (5 of 5 on 4c4c8e9)                                       | no autosave is a design pin, not a bug                                                                     |
| 9   | P3-AF-RACE-001  | green, double export as expected failure of P3-AF-BUG-002 | 47620614048 (5 of 5 on 4c4c8e9)                                       |                                                                                                            |
| 10  | P3-AF-RACE-002  | green                                                     | 47642927636 (owner re-runs, 5 of 5); merged head 2257056: 47660866348 | two timing flakes in the test on 47658894454, fixed on 2257056                                             |
| 11  | P3-AF-MASVS-001 | green (limit)                                             | 47642927636 (owner re-runs, 5 of 5); merged head 2257056: 47660866348 | the 4 components the merged manifest exports; lock clause not checked (no app lock)                        |
| 12  | P3-AF-MASVS-002 | green (limit)                                             | 47642927636 (owner re-runs, 5 of 5); merged head 2257056: 47660866348 | "removal from Recent" clause not checked (no route found); thumbnails recorded as P3-AF-FIND-001           |
| 13  | P3-AF-LOCK-001  | skipped by name                                           | none (discovery run 47637318033)                                      | `namedSkip`: no app lock at the pinned tag; P3-AF-OBS-001                                                  |
| 14  | P3-AF-NET-001   | green                                                     | 47642927636 (owner re-runs, 5 of 5); merged head 2257056: 47660866348 | no INTERNET, no inet group, no off-device socket; P3-AF-OBS-002                                            |
| 15  | P3-AF-A11Y-001  | green with filed exceptions                               | 47642927636 (owner re-runs, 5 of 5); merged head 2257056: 47660866348 | unnamed controls are the filed P3-AF-BUG-003 allowlist entries                                             |
| 16  | P3-AF-A11Y-002  | green with filed exceptions                               | 47642927636 (owner re-runs, 5 of 5); merged head 2257056: 47660866348 | targets under 48 dp are the filed BUG-003 entries; the font scale 2.0 check has a 320x640 screen confound  |

## Labels

- **PRODUCT BUG P3-AF-BUG-001** ([finding](../findings/P3-AF-BUG-001-docx-inflation-memory-kill.md)): a DOCX that inflates to 64 MiB takes the app's process down (lmkd kill, reason 3). Expected-failure test, `DefectGone` if it ever passes.
- **PRODUCT BUG P3-AF-BUG-002** ([finding](../findings/P3-AF-BUG-002-double-export-two-files.md)): a double tap on `Export as PDF` writes two files. Expected-failure test.
- **PRODUCT BUG P3-AF-BUG-003** ([finding](../findings/P3-AF-BUG-003-controls-without-names-or-below-48-dp.md)): controls without names or under 48 dp; an 8-entry allowlist in the A11Y cases, every entry names the finding.
- **Observations**: [P3-AF-OBS-001](../findings/P3-AF-OBS-001-no-app-lock-and-no-recents-protection-at-the-pin.md) (no app lock, no `FLAG_SECURE` or recents protection at the pin), [P3-AF-OBS-002](../findings/P3-AF-OBS-002-network-claims-and-the-apk.md) (the APK and the privacy text agree; the security text's network paragraph does not apply to this APK), [P3-AF-FIND-001](../findings/P3-AF-FIND-001-document-thumbnails-stay-in-cache.md) (document thumbnails stay in the cache).
- None of the three bugs is reported upstream; the maintainer decides.

## Expected-failure run lists

Runs in which the known-bug test passed as an expected failure (the labelled assertion failed, as it must while the bug exists), from `docs/evidence/p3-af-lane1.md`:

- **P3-AF-BUG-001** (6 runs): 47612285793, 47613169141, 47613760281, 47614760435, 47615716393, 47620614048. The 5 owner re-runs of 47620614048 passed it as well (owner report).
- **P3-AF-BUG-002** (4 runs): 47613760281 (the first observation, in the unwrapped test), 47614760435, 47615716393, 47620614048 (and its 5 re-runs).

## Re-runs

- Lane 1 (suites `af-l1-file-*`, `af-l1-state`, `-race`, `-kill`, `-smoke`): run 47620614048, 5 of 5 on `4c4c8e9`, void none.
- Lane 2: run 47642927636, 5 of 5 on `3ec4dfb`, void none (the owner counts the original run; `af-l2-a11y-targets` has the original and 4 re-runs, the other five suites the original and 5). 61 distinct job executions, all green.
- Merged head `2257056` (run 47660866348): all 35 jobs green. Run 47658894454 on `7015154` (docs only after a green head) had `af-l2-race` red twice, see below.

## Intermittent failures

- **P3-AF-STATE-001, an app crash, unlabelled.** `IllegalStateException: Underflow in restore - more restores than saves` at `Canvas.restore` on the main thread in a draw pass, within about a second of the `Add text` page tap. `af-l1-state` failed on 3 of about 28 completed runs (47615716393, 47644013449, 47644622243), about 10 %. Not under `expectDefect()` (a flaky suspected product bug), the rate is unmeasured, the stack is R8-obfuscated. Left on the BACKLOG; measuring the rate needs a discovery run, which the maintainer has not approved.
- **P3-AF-RACE-002, timing in the test.** Run 47658894454 (head `7015154`): the Recents sequence found no `Files` card (the screen was the launcher home) and, on the re-run, the Close sequence saw Quick Preview still listed in the stack while it was finishing. Fixed in `e977e21` (wait for the preview to leave the stack, wait for the launcher before the Recents key, save the stack on failure); green on 47660866348.

## Corrections and deviations

- **Commit `6014ea3`** ("test: add the artefact outcome and death classifiers") also deleted the first discovery specs (`git rm` was staged when it was made); its message does not say so. Not amended (no rewrite after a push).
- Plan corrections recorded in the lane notes: files picked from Recent or Downloads are read-only for the app (the edit lives in a private working copy); KILL-001 re-targeted to `Export as PDF` and "mid-write not proven"; STATE-002 no-autosave design pin; the merged manifest exports 4 components, not 5 (plan) or 3 (ruling); RACE-002's caller is DocumentsUI; MASVS-002's "removal from Recent" clause is not checked.
- No coordinate taps; gestures with no element form (the page-canvas tap, the long press in RACE-002) are anchored to a found element's bounds and logged as deviations.

## Open (see `BACKLOG.md`)

Filing P3-AF-BUG-001, -002 and -003 upstream; re-checking the known-bug tests on a newer release (each fails with `DefectGone` the day the bug is fixed); the STATE-001 crash rate and a ruling (finding or leave); the STATE-001 and STATE-002 follow-ups; the harder-batch cases (`AF-PDFACT-001` and others), a later lane.

## Budget

Lane 1: 1 discovery run plus 2 owner-approved uncounted ones (47612285793, 47614760435), 5 of 5 counted attempts, one owner-approved extra push. Lane 2: 1 discovery run, 3 of 5 counted attempts, 2 of 2 extra docs pushes, and one owner-approved test fix after the merge-head run (47658894454).
