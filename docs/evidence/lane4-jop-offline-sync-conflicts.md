# Lane 4 evidence: Joplin offline sync and conflicts

All run ids are GitHub Actions runs on the probe branch `chore/2026-11-29-p3-lane4-live-probe` (PR #4, never merged), artifacts named `p3-lane4-probe-round<N>-<run id>`. Probe code is not in this PR.

## Probe ledger (10-run cap)

| Round   | Run id      | Result in one line                                                                                                                                                                                                                                                                                                                                  |
| ------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1       | 46195137450 | Recon: WebDAV route works; airplane command cuts the guest path; svc wifi and data do not; adb root works; run-as refused; Doze deep idle reachable with `enable deep` then `force-idle`. Navigation and sidebar steps were test bugs.                                                                                                              |
| 2       | 46227744465 | Navigation fix works; "Add new" is a speed-dial; the Appium session died in a 240 s idle wait (newCommandTimeout 180 s, test bug). SQLite readable as root (37 tables).                                                                                                                                                                             |
| 3       | 46229252275 | Note B created through the UI; note A blocked by the geolocation prompt. Mid-sync cut at 1.8 s after the tap: "Network request failed" about 21 s later, then "Sync: finished" with no on-screen error.                                                                                                                                             |
| 4       | 46230075844 | Proxy: 200 through 10.0.2.2:18080 with and without a Host rewrite; injected 503 and 429 seen in the proxy log. Mid-sync cut at 1.1 s after the tap: "Network request failed" about 22 s later; no retry in about 2 min.                                                                                                                             |
| 5       | 46233410817 | Offline note D not created (editor fields not found: probe gap). Mid-sync cut at 0.3 s after the tap: no failure line; the sync went silent for 30 s and uploaded note E about 6 s after restore, with no second sync start. Retry tap failed (drawer showed Cancel while the sync ran). Proxy stage never reached the proxy (navigation test bug). |
| 6       | 46239190305 | In progress at the time of writing. Gates: idle-gated retry; terminal-state waits; offline note D and reconnect; cut at 1.0 s; proxy 503 and 429 from the main screen.                                                                                                                                                                              |
| 7 to 10 | not run     | Planned: both cut timings as separate observations (see below); conflict (SYNC-004, G4); delete versus offline edit (SYNC-006); attachment and missing resource (SYNC-001, SYNC-005); throttle (SYNC-003); batch (SYNC-008); Doze with a queued note (SYNC-009).                                                                                    |

## Decisions

**Serialized-item model.** Items under the root are `<32 hex>.md` files: a title line, a blank line, the body, a blank line, then `key: value` lines ending in `type_`. Observed codes: `type_ 1` note (5 items in round 1), `type_ 2` notebook (1), `type_ 4` resource metadata (3). Codes 5 (tag) and 6 (note-tag) are not observed on this image (tags: 0 in round 2 SQLite), so they are unconfirmed. Implemented in `src/oracles/jop-sync-items.ts`; truncated and malformed items are rejected.

**SQLite access.** Readable: `adb root` works on this userdebug image, and `/data/data/net.cozic.joplin/databases/joplin.sqlite` (37 tables in rounds 2 and 3) can be read with `adb exec-out cat` as root and opened with `node:sqlite` (Node 22.23.5, no flag; prints an ExperimentalWarning). `run-as` is refused (not debuggable). The raw file is never written under artifacts/, because the settings table may hold the sync password; the spec reads it in-process and saves counts and the lane's own rows only.

**Network cut.** `cmd connectivity airplane-mode enable|disable` cuts and restores the path to 10.0.2.2:8080 (round 1: guest GET returned EXIT=1 during the cut and 200 after). `svc wifi` and `svc data` do not cut it. The `settings put` airplane broadcast needs root and was not used.

**Sync trigger and completion.** Trigger: drawer Sidebar, then the Synchronize item (content-desc), after the drawer is confirmed by the first note's x position (0 closed, about 250 open). Completion: logcat terminal state, "Sync: finished" (with or without "Network request failed" before it), plus a server poll on the marker, with a deadline. Joplin also runs its own "Starting scheduled sync"; the logcat is cleared before each trigger and the count of scheduled starts is recorded.

**Two cut timings, recorded as separate observations.** Round 4 cut at 1.1 s after the tap and saw a failure about 22 s later. Round 5 cut at 0.3 s and saw a silent hang that completed after restore. Round 6 cut at 1.0 s. These are not tuned to get one result: each round records its own cut time and its own outcome. The outcome is taken from the terminal state, never from a fixed interval.

**Retry gate.** A retry is allowed only when the drawer shows Synchronize and not Cancel (Cancel means a sync is running; round 5).

**Note creation route.** Add new (content-desc "Add new", resource-id "fab") opens a speed-dial; "New note" (content-desc) opens the editor. The one-time "Save geolocation?" prompt is dismissed with its "No" button (content-desc). Title and body go into the first two EditText fields; the editor is polled up to 20 s.

**Attachment route.** The speed-dial "Attachment" item opens the Android system file picker (Images, Audio, Videos, Show roots). Not yet driven (round 7 or later).

**Fault injection route.** A proxy on 127.0.0.1:18080 forwards to the harness Nextcloud and answers 503 or 429 (Retry-After 30) on demand. Nextcloud accepts Host 10.0.2.2:18080 through the proxy (round 4: 200). The harness is not changed.

**Doze.** `dumpsys deviceidle enable deep` followed by `cmd deviceidle force-idle` gives IDLE (round 1). `force-idle light` stops at ACTIVE. The queued-note Doze case is not yet run.

**Background sync.** Joplin runs "Starting scheduled sync" on its own (seen in rounds 3, 4 and 5). Its interval is not yet measured; the probe counts the starts in each log.

## Case status

Each case is settled only by a pass with its run id, or by DEFERRED with its evidence. Nothing here is a pass yet except the precondition.

| Case                                                         | Status                            | Evidence so far                                                                                                                         |
| ------------------------------------------------------------ | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| P3-JOP-SYNC-001 offline note and attachment queue, reconnect | DEFERRED (pending rounds 7 and 8) | Round 5: offline note D not created (probe gap). Attachment picker observed (round 3).                                                  |
| P3-JOP-SYNC-002 mid-sync network drop, restore               | DEFERRED (pending rounds 6, 7)    | Round 3, round 4: failure after about 21-22 s, no retry. Round 5: silent hang, completed after restore. Two outcomes, timing-dependent. |
| P3-JOP-SYNC-003 throttled sync                               | DEFERRED (pending round 8)        | Not run. `adb emu network speed gsm` is the planned primitive.                                                                          |
| P3-JOP-SYNC-004 two-writer text conflict (G4)                | DEFERRED (pending round 7)        | Not run. The conflict presentation is unobserved.                                                                                       |
| P3-JOP-SYNC-005 binary attachment or missing resource        | DEFERRED (pending round 8)        | Not run.                                                                                                                                |
| P3-JOP-SYNC-006 server delete versus offline edit            | DEFERRED (pending round 7)        | Not run.                                                                                                                                |
| P3-JOP-SYNC-007 HTTP 503 or 429 mid-sync                     | DEFERRED (pending round 6)        | Proxy matrix round 4; injected responses seen at the proxy. Real-app effect not yet observed.                                           |
| P3-JOP-SYNC-008 multi-note offline batch                     | DEFERRED (pending round 9)        | Not run.                                                                                                                                |
| P3-JOP-SYNC-009 background sync recovery after Doze          | DEFERRED (pending round 9)        | Deep idle reached (round 1). Queued-note case not run.                                                                                  |

## G4 (Joplin two-writer conflict UX)

OPEN. Round 7 is planned to decide it: implement SYNC-004 against the observed conflict presentation, or namedSkip it with the dumps and run ids. No conflict presentation has been observed yet.

## Weak selectors and mitigations

- Drawer open: confirmed by the first note's x position (closed 0, open about 250). Mitigation: dump before and after the tap.
- Geolocation prompt: matched by the text "Save geolocation?" and dismissed with content-desc "No". Mitigation: dump before the tap.
- Speed-dial entries: content-desc, not resource ids. Mitigation: wait for the editor fields before typing.
- Sync status entry ("Tools, Logs, profiles, sync status"): label seen in the round 4 drawer; the status screen content is not yet confirmed.

## Timings and CI

Per-case wall times and the job budget are filled in from the first green run. Job `p3-jop-offline-sync-conflicts`: timeout-minutes 60; step caps 1+1+3+1+3+5+1+1+30+2+1+1 = 50; margin 10.

## Lockfile and harness-dist counts

Not yet counted on this PR; they will be counted from the CI logs of the first runs.
