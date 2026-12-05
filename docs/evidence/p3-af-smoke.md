# P3 Artefact smoke (P3-AF-SMOKE-001): evidence

Artefact v3.0.0-beta.11, official unmodified APK, Android emulator API 34 x86_64 in CI. Plan:
[docs/plans/2026-12-06-p3-artefact-smoke.md](../plans/2026-12-06-p3-artefact-smoke.md). Artifacts expire 14 days after
their run; the excerpts below are what stays.

## Runs

| Run         | Head      | Job             | Counted | Verdict | Label | Note                                                        |
| ----------- | --------- | --------------- | ------- | ------- | ----- | ----------------------------------------------------------- |
| 47557726406 | `730e22f` | p3-af-badging   | no      | green   | none  | APK identity read (below). All four jobs green.             |
| 47558585880 | `bcd2a96` | p3-af-discovery | no      | green   | none  | Discovery. Reached the app; the viewer was **not** reached. |

Budget used: badging 1 of 1, discovery 1 of 1, counted 0 of 2.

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

## Frozen so far, and not frozen

| Item                    | State                                                                                  |
| ----------------------- | -------------------------------------------------------------------------------------- |
| First-run handler table | Frozen: system permission dialog (deny), then Welcome `Skip`. Evidence above.          |
| Route to the viewer     | **Not frozen.** Candidate: `Create` then `Open file` (system picker). Untested.        |
| Viewer marker           | **Not frozen.** No viewer dump yet.                                                    |
| Non-blank threshold     | **Not frozen.** No viewer screenshot yet.                                              |
| Logcat patterns         | Stock patterns, no false positive on healthy logs; not confirmed against a real crash. |

## Observations for later Artefact lanes

- AF-NET: no `INTERNET` permission in the APK.
- AF-LOCK: no recents screenshot taken yet.
- AF-MASVS: `dumpsys package` of the installed app is in the discovery artifact (`discovery/dumpsys-package.txt`).
- AF-A11Y: the Welcome `Skip` and `Continue` and the home tab names are `TextView`s inside an unnamed clickable `View`;
  the `Create` description sits on a non-clickable `View`.
