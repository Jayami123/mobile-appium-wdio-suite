# P3-BW-OBS-002: the copied value survives a force-stop inside the clear window (candidate)

- **Label:** OBSERVATION, candidate. One valid observation so far; no known-bug marker and no product bug label until a second valid observation of the same row. Not reported upstream.
- **Case:** `P3-BW-LEAK-002` (lane 3, regression guard expected protected: "the clipboard is empty about 10 s later in both runs, so the clear survives process death").
- **Version:** Bitwarden Android 2026.11.1, the pinned APK (bw-android `9468d84039b8`). Android emulator API 34 x86_64.

## The row

Kill run: copy the password (the proven lane 2 control, `LoginCopyPasswordButton`), with the clear-after set to 10 s. Force-stop the app 0.5 s after the copy, inside the window. Read the clipboard through the fixture's `ClipReaderActivity` 12 s after the force-stop. The oracle expects no clip (`no-clip`).

## Observation

- Run 48085030593 (head `3937745`, job `p3-bw-l3-leak-002`, log: `kill: clip 12 s after the force-stop sensitive=true`): the clip is still present with `IS_SENSITIVE=true`. The row is red.
- The read is valid for this run: the reader is started from the home screen (a focus change), and the same read method returned `sensitive=true` at the copy and `no-clip` 12 s after each normal copy in the same job.
- The normal-run rows of the same job are green: for the password and the username, TOTP and note copies, the clip is `sensitive=true` at the copy and `no-clip` 12 s later. So the 10 s clear fired in the normal run.

## Why it is only a candidate

- One valid observation. The earlier kill read in run 48078863132 was void (the reader was already the top activity and logged nothing), and it is not evidence either way.
- What the app does after a force-stop is decided by WorkManager (the clear is a scheduled job, `BitwardenClipboardManagerImpl.kt` 38 to 80 in the pinned clone). A force-stop cancels the app's scheduled work on Android, so the clear may simply not run after a force-stop. That would be a product behaviour the case's oracle is meant to catch, but it is not yet observed directly: the WorkManager state was not dumped in this run.
- The clip reader reads the primary clip only while it has focus; the read is valid, but the clipboard's own state after a force-stop was not dumped.

## What would settle it

- A second valid run of the same row (the next run of `p3-bw-l3-leak-002` on this head).
- A dump of the WorkManager or jobscheduler state for the app after the force-stop, which shows whether the clear was scheduled or cancelled.

## Next

If the second valid run is red too, this becomes a product bug candidate with two observations; the known-bug marker and a finding file under `P3-BW-BUG-004` follow the same rule as the other cases.
