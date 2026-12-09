# P3-BW-BUG-004: a copied password stays on the clipboard after a force-stop inside the clear window

- **Label:** PRODUCT BUG, proposed. Two valid observations on the pinned build. Not reported upstream; the maintainer decides the label.
- **Case:** `P3-BW-LEAK-002` (lane 3, regression guard: "the clipboard is empty about 10 s later in both runs, so the clear survives process death").
- **Version:** Bitwarden Android 2026.11.1, the pinned APK (bw-android `9468d84039b8`). Android emulator API 34 x86_64. Vaultwarden 1.37.5 (harness v0.6.17).

## Claim, limited to what is observed

With the clear-after set to 10 s, a copied password is still on the clipboard, with its sensitive flag, 12 s after the app is force-stopped 0.5 s after the copy. This is observed for a force-stop inside the 10 s window only. Nothing here is a claim about a normal exit, a background kill, or a longer wait.

## Oracle (from the case list, unchanged)

The clipboard is empty about 10 s later in both runs (the normal run and the run with a force-stop inside the window), so the clear survives process death. The control for the normal run is in the same job and passes.

## Observations

| Run                          | Job                 | Kill row (force-stop 0.5 s after the copy, read 12 s after) |
| ---------------------------- | ------------------- | ----------------------------------------------------------- |
| 48085030593 (head `3937745`) | `p3-bw-l3-leak-002` | `kill: clip 12 s after the force-stop sensitive=true`: red  |
| 48090329244 (head `ccd3b8e`) | `p3-bw-l3-leak-002` | `kill: clip 12 s after the force-stop sensitive=true`: red  |

- The reads are valid: the reader is started from the home screen first, so it gains focus and logs its clip line (`clip sensitive=true` at the copy, in the same job, and `no-clip` 12 s after each normal copy).
- The normal-run rows of the same job are green (password, username, TOTP and note), so the clear fires in the normal run under the same setting.
- The setting was applied: the Other row reads "10 seconds. Clear clipboard" after the tap (asserted in the spec).

## Source and mechanism (not established here)

- The clear is scheduled by `BitwardenClipboardManagerImpl.kt` (lines 38 to 80 of the pinned clone, WorkManager). A force-stop cancels the app's scheduled work on Android, so the clear may never run after a force-stop. That is consistent with the observation but NOT shown: the WorkManager or jobscheduler state was not dumped in either run.

## What this does not establish

- Whether a normal process exit or a background kill (no force-stop) also leaves the value. Not run.
- Whether the value would be readable by another app after the window. The reader is the fixture app; no other app was tested.
- The cause inside the app (scheduling, cancellation or a missed clear). The WorkManager dump is the step that would settle it.

## Next

- A dump of the WorkManager or jobscheduler state for the app after the force-stop (the cause, not the observation).
- A run of the normal-exit and background-kill rows, if the maintainer wants the claim widened.
- The known-bug marker is on the kill row of `leak-002.spec.ts` (`expectDefect("P3-BW-BUG-004", ...)`), added after the second observation.
