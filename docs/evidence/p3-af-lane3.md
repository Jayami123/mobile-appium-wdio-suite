# P3 Artefact lane 3 (link taps, print cache, backup rules): evidence

Artefact v3.0.0-beta.11, official unmodified APK, Android emulator API 34 x86_64 in CI (userdebug image, `adb root` from the start of each session). Plan note: [docs/plans/2026-12-06-p3-af-lane3.md](../plans/2026-12-06-p3-af-lane3.md). Branch `feat/2026-12-06-p3-af-lane3`, PR 25, stacked on PR 24.
Artifacts expire 14 days after their run; the excerpts here are what stays. No password, token or secret value appears in this file. The discovery job and its specs were removed after the discovery runs (commits `ffb7099`, `0e970a1`, `dbf69e6`), so this file is the record of the discovery results.

## Runs

| Run         | Head      | Kind                                                | Result                                                                                                                                                                                                                            | Label            | Note                                                                                                              |
| ----------- | --------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------- |
| 47682861121 | `aac4f30` | discovery 1 (uncounted)                             | backup answered; links and print inconclusive                                                                                                                                                                                     | TEST BUG         | the probe took the home screen's `Recent` card as the page; `More options` matched by name the hidden home button |
| 47686809379 | `34e86b3` | discovery 2 (uncounted)                             | taps hit after the page was measured from the screenshot; Print reachable in the PDF overflow menu (clickable parent `[72,179][308,220]`), opens `com.android.printspooler`; a plain PDF print leaves no `out-*` after force-stop | none (discovery) | the page is measured from the screenshot, not from a node                                                         |
| 47688529077 | `0619d17` | discovery 3 (uncounted)                             | `Open` tapped through the clickable parent of the exact `Open` text (`[195,380][274,428]`); the link rows are in the table below; `Set password` not reachable by scrolling the overflow menu (the swipe closed it)               | none (discovery) | source of the BUG-004 rows                                                                                        |
| 47690985319 | `3b29b62` | first case jobs (not counted)                       | BACKUP green (2 of 2); PDFACT 3 passed, 5 failed                                                                                                                                                                                  | TEST BUG         | page measurement broke on the floating title chip: measured top 106, height 383, instead of 75 and 414            |
| 47692092909 | `953dc12` | case job (not counted)                              | PDFACT 7 of 8; the `mailto` row failed                                                                                                                                                                                            | TEST BUG         | a long file name made the title chip full width over the edge columns; measured top 103                           |
| 47693093698 | `8a317ee` | case jobs, counted run 1 (PDFACT, BACKUP)           | all green: PDFACT 8 of 8 (2 controls and 6 expected failures), BACKUP 2 of 2. Also discovery round 4: the `More tools` sheet and the Encryption screen                                                                            | none             | COUNTED RUN 1 for PDFACT and BACKUP                                                                               |
| 47695664006 | `ff78bef` | discovery 5 (uncounted)                             | `Set password` drove OK (`Setting password…` gone after 2 polls); `<title>_protected.pdf` (1369 bytes) in Downloads; the protected file opened through the picker; probe stopped at two candidates for the password prompt        | none (discovery) | the Appium log holds 0 occurrences of the secret                                                                  |
| 47697364096 | `348aba5` | discovery 6 (uncounted)                             | the `OK` container opened the viewer after 1 poll; Print opened `printspooler`; no `out-*` before the print; after the print and after force-stop `out-100213860858.pdf` (714 bytes, `%PDF-1.5`, no `/Encrypt`, sentinel found)   | none (discovery) | EVIDENCE 1 for P3-AF-BUG-005                                                                                      |
| 47699443484 | `6b756e0` | case jobs, counted run 1 (LEAK), 2 (PDFACT, BACKUP) | all green including LEAK 2 of 2: control (plain print) leaves no `out-*`; case `out-92362199867.pdf` (713 bytes, no `/Encrypt`, sentinel found), an expected failure of P3-AF-BUG-005. PDFACT 8 of 8, BACKUP 2 of 2               | none             | COUNTED RUN 2 for PDFACT and BACKUP; COUNTED RUN 1 for LEAK. Secret count in `appium-server.log`: 0               |
| 47701323764 | `dbf69e6` | final state, after the discovery code was removed   | all 38 jobs green: LEAK 2 of 2 (`out-105102904144.pdf`, 714 bytes, no `/Encrypt`, sentinel found), PDFACT 8 of 8, BACKUP 2 of 2                                                                                                   | none             | COUNTED RUN 2 for LEAK. Confirms the final tree for all three cases                                               |

Not this PR's runs (PR 24, head `15720c1`, seen in the same window):

| Run         | Head         | Job              | What happened                                                                                                            | Label                    |
| ----------- | ------------ | ---------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------ |
| 47677477908 | `15720c1`    | `af-l1-file-big` | attempt 1 failed once: socket hang up in the 64 MiB known-bug area (documented heavy tail); attempt 2, all 35 jobs green | non-PR flake, not lane 3 |
| 47675576725 | not recorded | `p3-bw-l2-masvs` | attempt 1 failed once: MASVS-003 vault title not ready within 30 s; attempt 2 green                                      | non-PR flake, not lane 3 |

## Verdicts

| Case             | Verdict                                                                              | Counted runs                       | Finding                                                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------ | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| P3-AF-PDFACT-001 | PRODUCT BUG: link schemes outside the allow-list are offered or started              | 47693093698, 47699443484 (2 green) | [P3-AF-BUG-004](../findings/P3-AF-BUG-004-pdf-link-taps-skip-the-scheme-allow-list.md) (2 controls and 6 expected failures)       |
| P3-AF-LEAK-001   | PRODUCT BUG: a printed protected document leaves an unlocked copy in the app's cache | 47699443484, 47701323764 (2 green) | [P3-AF-BUG-005](../findings/P3-AF-BUG-005-print-leaves-an-unlocked-copy-in-cache.md) (1 control and 1 expected failure, each run) |
| P3-AF-BACKUP-001 | PROTECTED dynamically; hardening finding for the static rules                        | 47693093698, 47699443484 (2 green) | [P3-AF-FIND-002](../findings/P3-AF-FIND-002-no-data-extraction-rules.md) (hardening, not a bug)                                   |

## Budget

Discovery: five discovery runs (47682861121, 47686809379, 47688529077, 47695664006, 47697364096), plus discovery round 4 inside run 47693093698. Uncounted case-job runs that were red on a test bug: 47690985319 and 47692092909. Counted: PDFACT 2 of 2 (47693093698, 47699443484), BACKUP 2 of 2 (the same two), LEAK 2 of 2 (47699443484, 47701323764). Final-tree run 47701323764 (38 jobs green). No void is recorded for this lane.

## Per-case results

### P3-AF-PDFACT-001: link taps (PRODUCT BUG P3-AF-BUG-004)

Oracle (plan v2, section 5): per link, whether the confirm dialog is shown, its text, and the `START ... act=android.intent.action.VIEW dat=<scheme>` logcat line. Pass rule: only https, http and mailto may be offered, and long links refused.

Observed on the page of a PDF whose link annotations were built by `src/fixtures/artefact-links.ts`. Each row is one link; the start line is the first `START` after `Open` (or after the tap when no dialog is shown).

| Row           | Link                                      | Dialog                                                                                 | START line after Open                                                                                                                      | Crash | Test                                                         |
| ------------- | ----------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ----- | ------------------------------------------------------------ |
| tel           | `tel:*%2306%23`                           | none (starts at once)                                                                  | `dat=tel:xxxxx cmp=com.android.dialer/.main.impl.MainActivity`, code 0                                                                     | no    | known bug (wrapped): `tel` is not on the allow-list          |
| mailto        | `mailto:a@b.test?attach=...`              | none (starts at once)                                                                  | `dat=mailto:...` code -91 ("No app on this phone can do that")                                                                             | no    | control: `mailto` is on the allow-list, graded on the scheme |
| https control | `https://example.test/a`                  | "Open web page", "Do you want to open the page at https://example.test?", Cancel, Open | none after Cancel                                                                                                                          | no    | control: the dialog is shown, Cancel closes it               |
| file          | `file:///sdcard/Download/x.pdf`           | "file://?"                                                                             | the app process dies (see the excerpt below); no START line                                                                                | yes   | known bug (wrapped)                                          |
| content       | `content://com.android.contacts/contacts` | shown                                                                                  | `dat=content://com.android.contacts/... cmp=com.android.contacts/.activities.PeopleActivity`, code 0; the permission controller then opens | no    | known bug (wrapped)                                          |
| javascript    | `javascript:alert(1)`                     | "javascript://null?"                                                                   | `dat=javascript:` code -91                                                                                                                 | no    | known bug (wrapped)                                          |
| smb           | `smb://h/s`                               | shown                                                                                  | `dat=smb://h/...` code -91                                                                                                                 | no    | known bug (wrapped)                                          |
| long https    | 3000-character `https` link               | shown: NOT refused (the engine's 2048 cap is never applied)                            | `dat=https://example.test/... cmp=org.chromium.webview_shell/.WebViewBrowserActivity`, code 0                                              | no    | known bug (wrapped)                                          |

Reading of the rows:

- `tel` and `mailto` start with no dialog (`AppViewModel.kt:539`). `mailto` is on the allow-list and is the control row for the start; `tel` is not on the list and is a known-bug row. The query (`attach=`) is not visible in the START line because Android redacts the data there, so the case is graded on the scheme only (plan decision 7).
- Every other scheme reaches the dialog (`AppViewModel.kt:540`). The dialog shows only `scheme://host` (`ClearApp.kt:491-493`), so the path and query of the link are hidden from the user.
- Open starts `ACTION_VIEW` for whatever string it holds (`AppViewModel.kt:561` to `564`). The engine's allow-list (`links.rs:40`) is not applied on this path. The 3000-character link was not refused.
- The six known-bug rows pass only as expected failures. Each fails with `DefectGone` the day its bug is fixed.

Excerpts (2 lines each at most):

```
START u0 {act=android.intent.action.VIEW dat=smb://h/...} with LAUNCH_MULTIPLE from uid 10141 result code=-91
E AndroidRuntime: FATAL EXCEPTION: main
E AndroidRuntime: android.os.FileUriExposedException: file:///sdcard/Download/x.pdf exposed beyond app through Intent.getData()
```

The `file` row is from discovery 3 (run 47688529077, `link-04` log): the `FATAL EXCEPTION: main` line, then the `FileUriExposedException` above; the app process was dead afterwards. It is recorded as part of P3-AF-BUG-004 and not as a separate finding.

Test status after the counted runs: PDFACT 8 of 8 in 47693093698 and 47699443484 (2 controls and 6 expected failures). The page measurement and the taps are the accepted deviations in the section below.

### P3-AF-LEAK-001: print cache (PRODUCT BUG P3-AF-BUG-005)

Oracle: after Print and a force-stop, an `out-*.pdf` in the app's cache that does not open without the password is the finding. Read with root; the scan is read-only, and the `out-*` files this run created were removed after they were recorded.

- Source: the print path copies the unlocked copy to `cacheDir/out-<nanoTime>` (`AppViewModel.kt:2370`) and nothing deletes it (`MainActivity.kt:225` to `247`).
- Encrypted source: the app's own `Set password` flow (plan decision 4). In discovery 5 (47695664006) the output was `<title>_protected.pdf` (1369 bytes) in Downloads, and the protected file opened through the picker.
- Control: a plain PDF printed and force-stopped leaves no `out-*` in cache (discovery 2, 47686809379, and discovery 3, 47688529077; the control in 47699443484 and 47701323764).
- Case: `out-100213860858.pdf` (714 bytes), `out-92362199867.pdf` (713 bytes, counted run 1), `out-105102904144.pdf` (714 bytes, final tree). Each has `%PDF-1.5` at the start, no literal `/Encrypt`, and the sentinel text.

Excerpts:

```
out-100213860858.pdf: size 714 bytes, first 8 bytes %PDF-1.5, literal /Encrypt no, literal %PDF yes, sentinel found (bytes not saved)
-rw------- 1 u0_a141 u0_a141_cache  714 2026-12-06 20:31 out-100213860858.pdf
```

Three observations of the same result (47697364096, 47699443484, 47701323764). Impact, stated as the finding states it: the copy is in the app's private cache, not readable by other apps; it is reachable with root or on a debuggable or rooted device; `allowBackup` is off and the backup case shows the app is not backed up. So the exposure is residue after the session, not a remote one, and it stays until the cache is cleared.

Deviation: the plan's control was the Remove password flow (decision 4 and the plan's LEAK control). The `Remove password` tab matched twice, so that control was not reached. The control that ran is a plain print, with the same oracle. Recorded as an open item in `docs/BACKLOG.md`.

### P3-AF-BACKUP-001: backup rules (PROTECTED dynamically; hardening finding P3-AF-FIND-002)

Static (`src/mobile/artefact/manifest-backup.ts` on the merged manifest from `aapt2 dump xmltree` of the pinned APK; the spec records it as an observation, not an assertion): `allowBackup="false"` (`AndroidManifest.xml:33`), targetSdk 37 (`build.gradle.kts:250`), no `dataExtractionRules` and no `fullBackupContent`; `res/xml` holds only `file_paths.xml` and the widget files. Bitwarden and OpenTodo ship rules.

Dynamic (counted runs 47693093698 and 47699443484, 2 of 2 green):

- `bmgr` was off at the start; it was turned on for the case (`bmgr enable true`) and restored to off afterwards.
- The control `com.p3probe.control` (`allowBackup="true"`) was backed up to `_full/com.p3probe.control` and listed under "Ever backed up".
- Artefact: `backupnow` answered "Backup is not allowed"; its classification is not-backed-up, with the control present. The oracle reads PROTECTED.

Device-to-device transfer cannot run in CI. The Google documentation claim about `allowBackup="false"` and API 31 and up was not checked here.

## Accepted deviations

Recorded as the lane's deviations, for the maintainer to accept or reject:

1. Link taps are anchored to a measured page region, not to an element: the page has no accessibility node for the links. The region comes from the screenshot (`method screenshot-white-band`). Logged on every row.
2. Page measurement comes from the screenshot edge columns, with a bounded wait for the transient title chip: 8 s, 500 ms steps, no taps while waiting. The first case runs measured the chip and failed (see the test bugs).
3. Bounds-anchored taps on dialog and menu buttons: each is the clickable parent of an exact text (for example `Open` and `OK`).
4. `Open` is tapped for every scheme on the throwaway emulator (plan decision 6). `smb:`, `javascript:` and `content:` have no handler here, `file:` opens nothing private, `tel:*%2306%23` opens only the dialer.
5. The password is typed by keycodes, not through Appium (whose debug log is uploaded). It is scrubbed from every note and dump, and no screenshot is taken while a password field is on screen.
6. Foreign apps a link started (dialer, contacts, webview_shell) are force-stopped between rows as harness cleanup.
7. The `out-*` files this run created are removed after they are recorded.
8. `bmgr` is restored to its start state (off) after the case.
9. The LEAK control is a plain print, not the Remove password flow (the tab matched twice; see P3-AF-LEAK-001).

## Test bugs found and fixed

Three runs were red on a TEST BUG, with the cause recorded in the run:

- Run 47682861121 (discovery 1): the probe took the home screen's `Recent` card as the page, and `More options` matched a hidden home button by name.
- Run 47690985319 (first case jobs): the page measurement broke on the floating title chip (measured top 106, height 383, instead of 75 and 414).
- Run 47692092909: a long file name made the chip full width over the edge columns (measured top 103). The `mailto` row failed.

The fixes are in these commits, in order (subjects as committed): `aac4f30` run the backup discovery first so a cap cannot hide it; `89c1b43` reopen the link viewer without a force-stop first; `f3f895f` measure the link viewer page region instead of using the largest node; `5b22d1f` pick the viewer overflow button by bounds; `34e86b3` dump every tools tab to find the password flow; `e1bd59d` tap the dialog Open through its clickable parent; `0619d17` scroll the viewer menu to the set password screen; `3b29b62` reach the set password screen through more tools; `953dc12` measure the page from its edge columns so the title chip cannot break it; `8a317ee` wait for the title chip to fade before measuring the page.

Counted runs are only the green ones after these fixes (47693093698 onward).

## Plan corrections

1. LEAK-001 control: the plan named the Remove password flow; the run used a plain print. The Remove password tab matched twice and was not reached.
2. Link taps: the page has no link node. The plan's fallback for that case was the in-app link list (`openLink`); it was not used, because no UI route to it was proven. The taps are anchored to a measured region instead (deviation 1).
3. Print dialog: Print is reached through the PDF overflow menu and opens `com.android.printspooler`. The fallback in plan decision 2 was not used.
4. Open is tapped for every scheme (plan decision 6, already a change from the first proposal).
5. Mailto: the query is redacted in the START line; the case is graded on the scheme (decision 7).

## Unknowns from the plan

| Plan unknown                                                      | Status                                                                                                                                    |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Does the native bridge filter link URIs before Kotlin?         | Settled by the rows: no filter on the link taps; every non-allow-listed scheme reaches the START line or the dialog.                      |
| 2. Are link taps reachable by UiAutomator?                        | Settled as "not by an accessible node": the page has no link node. Taps are by measured region (deviation 1). The in-app list is not run. |
| 3. Does a Print tap leave `out-*.pdf` in cache?                   | Settled: yes, after print and force-stop, in three observations (P3-AF-BUG-005). The plain print control leaves none.                     |
| 4. Is the print dialog reachable by UiAutomator?                  | Settled: the Print entry and `com.android.printspooler` are reached. The plan's fallback (decision 2) was not used.                       |
| 5. Does the local transport hold Artefact's data after backupnow? | Settled: Artefact is not in `_full`; the control is (PROTECTED).                                                                          |

## Still open

- The in-app link list (`openLink`, `AppViewModel.kt:548`) was never run: no proven UI route to it. Backlog item.
- LEAK-001's Remove password control was not reached (the tab matched twice). Backlog item.
- Device-to-device transfer cannot run in CI; the Google documentation claim about `allowBackup="false"` and API 31 and up was not checked.
- The `mailto` query (`attach=`) is redacted by Android in the START line; its content is not observed.
- The findings are proposed, not reported upstream. The maintainer decides.
