# P3 Lane 1: Nextcloud offline and sync integrity (nc-offline-sync)

Status: DONE-WITH-DEFERRALS. Lane PR: #5 (feat/2026-11-29-p3-lane1-nc-offline-sync), ready for review, not merged. Probe PR:
#3 (chore/2026-11-29-p3-lane1-live-probe), draft, never merged. Probe runs used: 16 of 16 (the owner cap).

## Scope

Nextcloud Android 35.1.0 (official unmodified APK, package com.nextcloud.client) against the pinned harness Nextcloud
35.0.3 on the Android emulator (API 34, x86_64) through Appium 3, UiAutomator2 driver 8.7.3 and WebdriverIO 10.2.0.
Eight cases, P3-NC-OFF-001 to 008.

## Owner decisions

- Probe cap raised from 10 to 16 runs (runs 9 to 16). Each remaining run tested at least two open gates.
- The 503/500 route is a host-side fault proxy in the lane's fixtures. It is built and unit-tested (15 tests) but was not
  exercised on the emulator; OFF-005 is deferred.
- The chunk threshold is read from the pinned Nextcloud Android library source and confirmed by probe logcat.
- Seeds are found by the Filename row id, never by search.
- Accepted at the end: the `deferred` verdict kind, and the root-level `lane1-drop-<hex>` file name.

## Case table (final)

| Case          | Verdict  | Evidence                                                                                                        |
| ------------- | -------- | --------------------------------------------------------------------------------------------------------------- |
| P3-NC-OFF-001 | pass     | CI run 46240498087 (`drop/` oracle: one intact object, SHA-256 match, one row, no remnant)                      |
| P3-NC-OFF-002 | pass     | CI run 46240498087 (`drop/`: chunks 201 in order, the transfer directory gone)                                  |
| P3-NC-OFF-003 | deferred | throttled link not measured; probe runs 46228373586, 46230187883                                                |
| P3-NC-OFF-004 | deferred | offline rename, move and delete: queued behaviour not reached; probe runs 46229551505, 46231733497, 46232390396 |
| P3-NC-OFF-005 | deferred | 503/500 proxy built and unit-tested, not exercised on the emulator                                              |
| P3-NC-OFF-006 | deferred | deep idle reproduced 8 of 8; resume from idle not isolated; probe run 46230187883                               |
| P3-NC-OFF-007 | deferred | keep-offline Sync item present; no outcome observed; probe runs 46231733497, 46232390396                        |
| P3-NC-OFF-008 | deferred | server delete with a queued offline rename not reached; probe runs 46229551505, 46231733497, 46232390396        |

Confirmed on head 9949173 by run 46241212626 (the same code). The full evidence is in `docs/evidence/lane1-nc-offline-sync.md`.

## Decisions

- Network cut: airplane mode, proven by a raw GET from the emulator that fails while cut and recovers after the restore.
- Doze: deep idle after `dumpsys deviceidle enable deep` and `cmd deviceidle force-idle`. Light idle is refused.
- Upload entry: the FAB (`com.nextcloud.client:id/fab_main`), then "Upload files" (`menu_upload_files`), the app's own local
  browser. "Upload content from other apps" is the system picker and is not used.
- Chunk threshold: the server reports a 104,857,600-byte chunk maximum; files above it are chunked into chunks of that size.
- In-flight detection: the transfer id from the logcat `MKCOL` line, and the transfer directory's chunk list.

## Lane job budget

Job `p3-nc-offline-sync`: timeout-minutes 55. Step caps sum to 44 (checkout 1, setup node 1, npm ci 3, KVM 1, build and
APKs 3, harness up 5, credentials 1, emulator 25, harness down 2, scan 1, upload 1). Margin 11, which meets the rule of at
least 10 minutes. The two specs run as separate processes, one after the other, on one emulator.

## Deviations (accepted by the owner)

- `deferred` is an extra verdict kind, for the DONE-WITH-DEFERRALS exit.
- The drop file lives at the server root as `lane1-drop-<hex>`, not in a `lane1-<case>-<hex>` folder. The sweep pattern
  covers it.
