# P3 Artefact smoke (P3-AF-SMOKE-001): evidence

Artefact v3.0.0-beta.11, official unmodified APK, Android emulator API 34 x86_64 in CI. Plan:
[docs/plans/2026-12-06-p3-artefact-smoke.md](../plans/2026-12-06-p3-artefact-smoke.md). Artifacts expire 14 days after
their run; the excerpts below are what stays.

## Runs

| Run                          | Head      | Job             | Counted                            | Verdict  | Label           | Note                                                                                                                                                                             |
| ---------------------------- | --------- | --------------- | ---------------------------------- | -------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 47557726406                  | `730e22f` | p3-af-badging   | no                                 | green    | none            | APK identity read (below). All four jobs green.                                                                                                                                  |
| 47558585880                  | `bcd2a96` | p3-af-discovery | no                                 | green    | none            | Discovery. Reached the app; the viewer was **not** reached.                                                                                                                      |
| 47560611823                  | `52b74bc` | p3-af-discovery | no                                 | green    | none            | Second discovery (owner amendment). **Reached the viewer** by the picker route. Also confirmed the signer line fix in `identity.txt`.                                            |
| 47561628026                  | `11f33e1` | p3-af-smoke     | **yes, attempt 1**                 | green    | none            | Spec passed in 15.3 s; emulator step 88 s. All four jobs green. Artifact `p3-af-smoke-47561628026`.                                                                              |
| 47563998999                  | `1a1b959` | p3-af-smoke     | **yes, attempt 2**                 | **red**  | TEST BUG (race) | `StrictSelectorError`: the file-name marker selector matched 2 elements. Same code as attempt 1 (only docs differ).                                                              |
| 47565425471                  | `3b3fd25` | p3-af-smoke     | **yes, attempt 3**                 | green    | none            | With the header-scoped viewer marker. Spec 20.5 s, emulator step 113 s, render 0.03004. History: the final head differs (see attempt 4).                                         |
| 47566034207                  | `9053edc` | p3-af-smoke     | **yes, attempt 4, the final head** | green    | none            | `enableAdbRoot` from main in use (`adb root: ok on attempt 1 of 3`). Spec 18.3 s, emulator step 109 s, render 0.03004. Job 145817871290.                                         |
| 47566034207 (re-runs 2 to 6) | `9053edc` | p3-af-smoke     | owner re-runs 1 to 5               | green x5 | none            | Jobs 145821161308 (1m51s), 145821846183 (2m22s), 145822688936 (1m58s), 145823366282 (2m15s), 145824207722 (2m10s). 0 void. Conclusion of every attempt read from the GitHub API. |

Budget used: badging 1 of 1, discovery 2 of 2 (the second is the owner's amendment at H1), counted attempts: 1 green and 2 red and 3 green on earlier heads, then attempt 4 (owner amendment, the push that switches the artefact lane to `enableAdbRoot` from main). The pass claim counts only runs on the final head: attempt 4 plus the owner's re-runs; attempts 1 to 3 are history.

## Badging (run 47557726406, artifact `p3-af-badging-47557726406`)

Package `com.chethan616.clearpdf`, launchable activity `com.chethan616.clearpdf.MainActivity`, versionCode 30000113,
minSdk 29, targetSdk 37, native code `x86_64`. Permissions: `RECORD_AUDIO`, `VIBRATE`, `FOREGROUND_SERVICE`,
`FOREGROUND_SERVICE_MEDIA_PLAYBACK`, `com.chethan616.clearpdf.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`. **No
`INTERNET`** (observation for AF-NET). Signer: v2 scheme only, `CN=ClearPDF Upload, O=ClearPDF, C=IN`, SHA-256
`92fa5060…01e9`, not a debug certificate.

## Discovery (run 47558585880, artifact `p3-af-discovery-47558585880`)

Emulator step 161 s of its 22 minute cap; the test took 1 m 13 s; `adb root` worked on attempt 1 ("restarting adbd as
root"). Dump names are in the artifact folder `artefact/run/`.

| Question               | Result                                                                                                                                                                                                                                                   |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First-run overlays     | One: the Welcome screen, left with the `TextView` text `Skip` (dump `002-overlay-af-welcome-skip.xml`). No system permission dialog appeared. After it the home screen shows (dump `003-after-overlays.xml`). 13 s in total.                             |
| Home screen            | Header `Artefact` (ImageView description), button `More options`, tabs `All`, `Notes`, `To-Do`, `PDFs`, tiles `Files`, `Pdf`, a `Create` button (description), `Record a voice note`. Dump `003-after-overlays.xml`.                                     |
| `Create` sheet         | `New note`, `To-do list`, `Mind map`, `New scan`, **`Open file`**, `Photos to PDF`, `Combine files` (dump `007-home-tap-4.xml`). `Open file` was **not tapped**: the explorer only opened and closed the sheet.                                          |
| `Files` screen         | Tabs `Recent`, `Starred`, `On device`, `0 FILES`, search box (dump `005-home-tap-2.xml`). Not explored further.                                                                                                                                          |
| Route: system picker   | **Not tried.** The explorer never reached the system picker (`picker up: false`). The route `Create` then `Open file` exists and is untested.                                                                                                            |
| Route: content intent  | VIEW on `content://media/external/file/<id>` with `--grant-read-uri-permission`: refusal screen `This one won't open` / `Artefact can't open this file any more. Open it again from the app it's in, or with Open file.` (dump `010-route-content.xml`). |
| Route: quick preview   | **Not run**: `cmd package resolve-activity` printed `No activity found` (it was given no data URI), so no component was available. A method fault of this discovery, not a finding about the app.                                                        |
| Route: `file://`       | Refusal screen with `/sdcard/Download/artefact-smoke-fixture.pdf: open failed: EACCES (Permission denied)` (dump `011-route-file.xml`). Same as the spike.                                                                                               |
| Viewer reached         | **No.**                                                                                                                                                                                                                                                  |
| Editor reachable       | Not tried (no viewer).                                                                                                                                                                                                                                   |
| Thread-stack self-test | `thread stacks: saved with debuggerd -j`; 532 lines, main thread `"main" prio=5 tid=1 Native`, in `discovery/stack-test/thread-stacks.txt`.                                                                                                              |
| Crash or ANR           | The classifier found none in any step (logcat tails `discovery/logcat-*.txt`). Its patterns are the stock Android ones; no real Artefact crash log has been seen, so they are not yet confirmed against one.                                             |
| Fixture                | `-rw-rw---- u0_a140 media_rw`, 589 bytes, in `/sdcard/Download`; MediaStore row present (`owner_package_name=NULL`); removed afterwards (`present after removal: false`). `com.android.documentsui` is installed.                                        |

### Render statistics (fraction of pixels not equal to the most common colour)

| Screen                           | Full screen | Page area | Background  |
| -------------------------------- | ----------- | --------- | ----------- |
| Welcome (`first-launch`)         | 0.9317      | 0.8439    | 255,255,255 |
| Home (`after-overlays`)          | 0.8130      | 0.7610    | 255,255,255 |
| Create sheet (`home-tap-4`)      | 0.8304      | 0.8200    | 194,194,194 |
| Refusal screen (`route-content`) | 0.2652      | 0.1045    | 230,236,244 |
| Refusal screen (`route-file`)    | 0.2658      | 0.1054    | 230,236,244 |

The refusal screen is far from blank (about 10 % of the page area), so a non-blank statistic alone cannot tell a
rendered PDF from the refusal screen. The viewer marker has to carry that. No viewer screenshot exists yet, so **no
threshold is frozen**.

### Findings about the spike

- A6 is confirmed. In spike run 47050922498 the SP-7 "home" and "settings" dumps are the Welcome screen and the
  "viewer" dump is this same refusal screen (`010-sp7-p1-viewer.xml`: `This one won't open`, `Close`). SP-7's selector
  sets say nothing about a viewer or an editor.

## Second discovery (run 47560611823, artifact `p3-af-discovery-47560611823`)

Emulator step and test times are in the job log; the test ran well inside its 485 s budget. Order as ruled: the picker
route, then Quick Preview. The content-intent and `file://` routes of the first run stand.

| Question                | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Picker route            | **Viewer reached.** Home, `Create` (View with description `Create`), `Open file` (TextView text), then `com.android.documentsui` opened on its Recent list. The fixture was already on the first picker screen: `artefact-smoke-fixture.pdf`, `589 B` (names in `discovery/screens.json`, key `picker-1`, and `run/actions.log`). Clicking it returned to the app and showed the viewer within 6 s. No navigation to `/sdcard/Download` was needed. 18 s in total. |
| Viewer screen           | App bar `Back`, title text `artefact-smoke-fixture`, text `Page 1 of 1`, `Find in document`, `Share`, `More options`; bottom toolbar `Edit PDF`, `Comment`, `Highlight`, `Draw`, `Fill & Sign`, `More tools`. The page shows the text `ARTEFACT SMOKE` in black on white (screenshot `run/006-viewer-12s.png`). Stable between 6 s and 12 s.                                                                                                                       |
| Quick Preview, properly | `resolve-activity` with the `content://` URI and `application/pdf` named `com.chethan616.clearpdf/.preview.QuickPreviewActivity`. Started with that component and `--grant-read-uri-permission`, the app still showed the refusal screen `This one won't open` (dump `run/007-route-quick-preview.xml`).                                                                                                                                                           |
| Editor reachable        | Controls named `Edit PDF`, `Comment`, `Highlight`, `Draw`, `Fill & Sign` are on the viewer (dump `run/006-viewer-12s.xml`). The editor question did not run: my "viewer reached" test wrongly said no, because the home screen's nodes stay in the tree under the viewer. Not tried and **not in scope** of this lane; the visible tools are an observation only (D7).                                                                                             |
| Thread stacks           | `debuggerd -j` worked again; `adb root` ok.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Crash or ANR            | None in any step (classifier false on every logcat tail, including the 249-line `logcat-viewer-12s.txt`).                                                                                                                                                                                                                                                                                                                                                          |

Two cautions for the smoke, both seen in this run:

- Appium's `getPageSource` right after the picker opened still returned the app's window, so the dump file
  `run/004-picker-1.xml` is not the picker. The picker's names come from a later source read and are in
  `discovery/screens.json` and `run/actions.log`. The click on the fixture used the element API and worked.
- `Quick Preview` is a text on the refusal screen too, and the home nodes stay in the tree under the viewer, so
  neither is a usable marker. `Page 1 of 1` is.

### Render statistics, page region (left 0, top 0.13, right 1, bottom 0.75; colour tolerance 32)

| Screenshot                                         | Non-background fraction | Background  |
| -------------------------------------------------- | ----------------------- | ----------- |
| Viewer at 6 s (`run/005-viewer-6s.png`)            | 0.02546                 | 255,255,255 |
| Viewer at 12 s (`run/006-viewer-12s.png`)          | 0.02546                 | 255,255,255 |
| Refusal screen (`run/007-route-quick-preview.png`) | 0.16423                 | 230,236,244 |
| Home (`run/003-after-overlays.png`)                | 0.79370                 | 255,255,255 |
| Blank page (synthetic, unit test)                  | 0                       | 255,255,255 |

## Frozen

| Item                                                      | Value and evidence                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First-run handler table                                   | System permission dialog (deny, **optional**: handled if present, nothing fails if absent), then the Welcome `TextView` text `Skip` (`run/002-overlay-af-welcome-skip.xml`, runs 47558585880 and 47560611823). About 11 to 13 s to the home screen. The action logs of both runs show only `af-welcome-skip` as fired; no permission dialog was recorded in either. |
| Route to the viewer (no Downloads fallback; BACKLOG item) | `Create` (description) then `Open file` (text) then, in the picker, the item with text `artefact-smoke-fixture.pdf` on its first (Recent) screen. `screens.json` key `picker-1`; viewer in `run/005-viewer-6s.xml`.                                                                                                                                                 |
| Viewer marker                                             | `TextView` text `Page 1 of 1` together with `TextView` text `artefact-smoke-fixture` (`run/006-viewer-12s.xml`). Neither is on the refusal screen (`run/007-route-quick-preview.xml`) or on home.                                                                                                                                                                   |
| Non-blank threshold                                       | Page region above, non-background fraction greater than **0.005**: the viewer measures 0.0255 (five times higher), a blank page 0. **The marker is the real oracle.** This is a second, weaker check: it does not tell the viewer from the refusal screen (0.164). Threshold 0.005 over the frozen region accepted by the owner at the Phase 3 go.                  |
| Logcat patterns                                           | The stock patterns in `src/mobile/artefact/logcat.ts`. No false positive on any healthy log of either run. **Checked against noise only:** no real crash has been seen, so a true positive has never been observed.                                                                                                                                                 |

## Observations for later Artefact lanes

- AF-NET: no `INTERNET` permission in the APK.
- AF-LOCK: no recents screenshot taken yet.
- AF-MASVS: `dumpsys package` of the installed app is in the discovery artifact (`discovery/dumpsys-package.txt`).
- AF-A11Y: the Welcome `Skip` and `Continue` and the home tab names are `TextView`s inside an unnamed clickable `View`;
  the `Create` description sits on a non-clickable `View`.

## Attempt 1 (run 47561628026, artifact `p3-af-smoke-47561628026`)

Steps from `run/actions.log`, times of day 19:49:24 to 19:49:38: fixture placed and listed by MediaStore; launch; first-run
overlay `af-welcome-skip` (the only one), home after 3.7 s; `Create` and `Open file` clicked; DocumentsUI foreground and
the fixture found in Recent by its exact text; viewer marker displayed; page region non-background fraction 0.02546;
no crash or ANR for the package and the process alive; fixture removed. `adb root` ok on attempt 1. Dumps
`run/001-overlay-af-welcome-skip.xml`, `run/002-home.xml`, `run/003-viewer.xml` and the screenshots next to them.

## Margins (rule: against the worst measured run)

| Check                                                                                    | Value                                            | Result                      |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------- |
| Worst measured emulator step (88 s) plus two failure captures of up to 2 min each        | about 5.5 min against the 22 min step cap        | about 16 min left           |
| Job: timeout 48 minus step caps (1+1+3+1+5+22+2+2 = 37)                                  | 11 min                                           | at least 10: ok             |
| Test timeout (mocha 660 s) against the worst measured test time                          | 15.3 s                                           | ok                          |
| Sum of the spec's wait limits                                                            | 460 s, below 660 s, below the 840 s cap          | ok                          |
| Theoretical worst case: test command at its 840 s cap, every diagnostic at its own limit | 840 s of 1320 s leaves 8 min before the step cap | **under 10 min**, see below |

The 840 s command cap belongs to `scripts/ci/run-wdio.sh`, shared with OpenTodo, and no shared constant is raised here.

## Found, not fixed

- **Theoretical 840 s case leaves 8 min of the 22 min emulator step** (same shape as the OpenTodo report). Proposed PR:
  `ci: leave ten minutes between the wdio command cap and the emulator step cap`.
- **Downloads fallback for the picker route** is untested; BACKLOG item. Proposed PR:
  `test: add a downloads fallback to the artefact picker route`.
- **Spike evidence is wrong for Artefact** (SP-7 "viewer" was the refusal screen). BACKLOG item. Proposed PR:
  `docs: correct the artefact spike evidence`.
- **Page source lags behind the window after the picker opens** (run 47560611823, dump `004-picker-1.xml` was the app's
  window). The smoke does not read page source there. Proposed PR: `fix: wait for the foreground window before dumping page source`.
- **The PR body footer** ("Generated by Claude Code") is re-added by the environment after every edit; the owner removes it in the UI.

## Attempt 2 (run 47563998999, artifact `p3-af-smoke-47563998999`): red, TEST BUG

- Failing step: `viewer` (`run/actions.log` ends at `step: viewer`). Steps before it ran as in attempt 1 (fixture found in
  Recent and clicked at 20:14:21). The spec failed after 20.2 s; the emulator step took 102 s.
- Error: `StrictSelectorError: strict mode violation: $("android=new UiSelector().text("artefact-smoke-fixture")")
resolved to 2 elements, expected 1` (`smoke.log`, thrown from the viewer marker wait). It is not the root-node
  "not ready" error, so `waitReady` rethrew it at once.
- Evidence of the two matches, `failure-opens-the-PDF-.../page-source.xml`: a `TextView` `artefact-smoke-fixture` at
  `[76,16][152,35]` (the viewer title, with `Page 1 of 1` at `[76,35][125,49]` right below it) and a second `TextView`
  `artefact-smoke-fixture` at `[81,79][215,101]`, which is the file listed in the home screen's Recent area under the
  viewer (home nodes stay in the tree). In attempt 1 the dump `run/003-viewer.xml` had only the title, so the home entry
  had not appeared by then: a timing difference, not a stall.
- The product is fine: both markers were displayed, no crash or ANR in `logcat.txt` (0 matches), the main thread in
  `thread-stacks.txt` is idle in `__epoll_pwait` (`"main" prio=5 tid=1 Native`). The thread-stack capture worked on the
  failure and on the worker exit (`debuggerd -j`, files `thread-stacks.txt` in both failure folders).
- Label: **TEST BUG** (the exact-text selector for the title is not unique once the app lists the file in Recent). Not
  a product bug, not environment. Nothing was changed after it; the rules hold the lane at H2 because it passed and
  failed on the same code.
- Proposed fix, not applied: do not use a strict single-element query for the title. Count the matches with `$$` and
  require at least one displayed title and the `Page 1 of 1` text, which is unique in both dumps.

## Fix and sweep after attempt 2 (owner ruling at H2)

- **Fix:** the viewer marker is no longer two single-element queries. `viewerMarkerShown` (`src/mobile/artefact/viewer.ts`)
  reads one page source and is true when a `artefact-smoke-fixture` text sits directly above a `Page 1 of 1` text with the
  same left edge (gap of at most 10 px). The app has no resource id or container to scope by, so the scope is this
  geometry from the viewer dumps (`run/003-viewer.xml` of run 47561628026, `page-source.xml` of run 47563998999). Unit
  tests cover the header alone, the header with the home entry in the tree before and after it (the attempt 2 case),
  the home entry alone, a missing page count, and the refusal screen. It does not assert anything about home nodes.
- **Sweep of the other single-element queries in the artefact spec**, each counted in every dump we have (first
  discovery `003-after-overlays.xml`, second discovery `006-viewer-12s.xml`, attempt 1 `run/003-viewer.xml`, attempt 2
  `page-source.xml`):

| Query                                                     | Used at                                          | Matches seen                                                                                                           | Verdict                           |
| --------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| description `Create`                                      | home, before the sheet                           | 1 on home; 0 under the viewer                                                                                          | unique; no home entry carries it  |
| text `Open file`                                          | the Create sheet                                 | 1 (a TextView; the View beside it uses a description)                                                                  | unique                            |
| text `artefact-smoke-fixture.pdf` (exact, in DocumentsUI) | picker, Recent                                   | 1 in the picker names; 0 in every app dump, because the app's home entry reads `artefact-smoke-fixture` without `.pdf` | unique; a home entry cannot match |
| text `Skip`                                               | first-run handler, also re-checked by later taps | 1 on the Welcome screen; 0 on home, the sheet and the viewer                                                           | unique                            |

No change was needed beyond the viewer marker.

## Attempt 3 (run 47565425471, artifact `p3-af-smoke-47565425471`): green

After the viewer marker fix. `run/actions.log`: overlay `af-welcome-skip` once (4.3 s after launch), marker displayed,
page region 0.03004, no crash or ANR and the process alive, fixture removed. Spec 20.5 s, emulator step 113 s.

## Attempt 4: the `enableAdbRoot` switch (owner ruling)

`main` gained `enableAdbRoot` in `src/mobile/device.ts` (PR #11). This head merges `origin/main`, makes `prepareDevice`
call it for artefact, and deletes the lane's own `src/mobile/root.ts` and test, so only one retry exists. The result of
the run on this head is not written here: it is read from the run itself. Margins above were measured on the earlier
heads; the worst measured emulator step is now 113 s (attempt 3).

## Verdict (Phase 4)

**P3-AF-SMOKE-001 passes.** On the final head `9053edc`, run 47566034207 has 6 green `p3-af-smoke` jobs: attempt 4 and the
owner's 5 re-runs (attempts 2 to 6), 0 void. Attempts 1 to 3 (runs 47561628026, 47563998999, 47565425471) were on earlier heads
and are history. The README row is flipped to a pass with this run.

Screen reached: the PDF viewer, marker `Page 1 of 1` with the file name `artefact-smoke-fixture` directly above it, and the
page region 0.03004 non-background (threshold 0.005; the marker is the oracle).

### Re-run durations

| Attempt      | Job id       | Job time            |
| ------------ | ------------ | ------------------- |
| 1 (the push) | 145817871290 | emulator step 109 s |
| 2 (re-run 1) | 145821161308 | 1m51s               |
| 3 (re-run 2) | 145821846183 | 2m22s               |
| 4 (re-run 3) | 145822688936 | 1m58s               |
| 5 (re-run 4) | 145823366282 | 2m15s               |
| 6 (re-run 5) | 145824207722 | 2m10s               |

The attempt column is GitHub's `run_attempt` of run 47566034207 (the push is attempt 1, the re-runs are 2 to 6). The longest whole job is 2m22s, so the worst measured emulator
step is under that, and the 113 s of attempt 3 (earlier head) remains the longest step measured on its own. Margins
above stand: about 16 min of the 22 min step cap, job margin 11 min, test 20.5 s at most against 660 s.

### Removal check

`git grep ensureAdbRoot` prints nothing; `src/mobile/root.ts` and `src/mobile/root.test.ts` do not exist. Only
`enableAdbRoot` in `src/mobile/device.ts` retries `adb root`.
