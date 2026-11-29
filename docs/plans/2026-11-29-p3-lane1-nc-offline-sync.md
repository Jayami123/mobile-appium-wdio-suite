# P3 Lane 1: Nextcloud offline and sync integrity (nc-offline-sync)

Status: in progress. Lane PR: feat/2026-11-29-p3-lane1-nc-offline-sync. Probe PR (draft, never merged):
https://github.com/Jayami123/mobile-appium-wdio-suite/pull/3 (chore/2026-11-29-p3-lane1-live-probe).

## Scope

Nextcloud Android 35.1.0 (official unmodified APK, package com.nextcloud.client) against the pinned harness Nextcloud
35.0.3 on the Android emulator (API 34, x86_64) through Appium 3, UiAutomator2 driver 8.7.3 and WebdriverIO 10.2.0.
Eight cases, P3-NC-OFF-001 to 008, each with a real-state oracle (WebDAV bytes and SHA-256, Postgres filecache rows).

## Owner decisions

- Probe cap raised from 10 to 16 runs (runs 9 to 16). Each remaining run tests at least two open gates.
- The 503/500 route is a host-side fault proxy started by the lane's CI step. If it cannot be built inside the lane's owned
  paths within two runs, the 503/500 cases are DEFERRED with probe evidence.
- The chunk threshold is read from the pinned Nextcloud Android library source, not measured by trial. One probe run
  confirms it.
- Seeds are found by the Filename row id, never by search.

## Decisions (see docs/evidence/lane1-nc-offline-sync.md for the evidence of each)

- Network cut: airplane mode, proven by a raw GET from the emulator that fails while cut and recovers after restore.
- Doze: deep idle after `dumpsys deviceidle enable deep` and `cmd deviceidle force-idle`. Light idle is refused.
- Upload entry: the FAB (`com.nextcloud.client:id/fab_main`), then "Upload files" (`menu_upload_files`) for the app's own
  local browser. "Upload content from other apps" is the system picker and is not used for these cases.
- Chunk threshold: from android-library 2.27.0 (`ChunkedFileUploadRemoteOperation`): MIN_CHUNK_SIZE 10,240,000 bytes,
  DEFAULT_CHUNK_SIZE 40,960,000 bytes; Wi-Fi with no server maximum uses the default, mobile uses the minimum.

## Case table

| Case          | Verdict | Evidence                                                        |
| ------------- | ------- | --------------------------------------------------------------- |
| P3-NC-OFF-001 | open    | mid-upload drop not yet exercised (probe round 10 planned)      |
| P3-NC-OFF-002 | open    | depends on the chunk-threshold confirmation (round 9)           |
| P3-NC-OFF-003 | open    | throttled link not measured (gsm shaping inconclusive, round 1) |
| P3-NC-OFF-004 | open    | offline rename, move and delete not yet probed                  |
| P3-NC-OFF-005 | open    | 503/500 route not built (fault proxy)                           |
| P3-NC-OFF-006 | open    | deep idle reproduced; resume not yet tested                     |
| P3-NC-OFF-007 | open    | keep-offline path not found yet                                 |
| P3-NC-OFF-008 | open    | server delete while offline rename not yet probed               |

## Lane job budget

Job `p3-nc-offline-sync`: timeout-minutes 55. Step caps sum to 44 (checkout 1, setup node 1, npm ci 3, KVM 1, build and
APKs 3, harness up 5, credentials 1, emulator 25, harness down 2, scan 1, upload 1). Margin 11, which meets the rule of
at least 10 minutes.

## Not done yet

- Fault proxy, mid-transfer specs, offline-queue specs, keep-offline specs, Doze resume spec, and verdicts.json for all
  eight cases. These land as the probe rounds settle each gate.
