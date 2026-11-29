# Lane 1 (nc-offline-sync) evidence

Probe evidence refers to runs on the probe branch (draft PR #3, chore/2026-11-29-p3-lane1-live-probe, never merged).
Probe artifacts are named `p3-lane1-probe-roundN-<run id>`. Probe runs used: 16 of 16 (the owner cap). Lane evidence refers
to runs on PR #5 (feat/2026-11-29-p3-lane1-nc-offline-sync), artifacts `p3-nc-offline-sync-<run id>`.

## Base

- origin/main at the start of the lane: eaef73d (merge of PR #1, Lane 0).
- Lane 4 (sibling) has a probe branch on origin (chore/2026-11-29-p3-lane4-live-probe) and no merge on main at the time of
  writing. Re-checked before PR A is opened; the rule is to merge main in, never rebase.

## Settled primitives

### Network cut: airplane mode

- Proof: a raw GET from the emulator, `toybox nc -w 5 10.0.2.2 8080` with an HTTP/1.0 request file. Ok only for HTTP/1.x 200.
- Runs: airplane cut fails the GET and recovers in 3.0 to 3.1 s in runs 46195136387, 46196202935, 46196757442,
  46197332805, 46197957240, 46198567559, 46199144167, 46199668235, 46229551505 and 46231733497 (the lane's own setup proofs
  repeated the cut in CI, run 46240498087).
- Rejected: `svc wifi disable` (GET 200 while disabled, run 46195136387). `svc data disable` (route moves eth0 to wlan0,
  GET 200 while disabled; runs 46196202935, 46196757442).

### Doze: deep idle

- `dumpsys deviceidle enable deep`, then `cmd deviceidle force-idle` prints "Now forced in to deep idle mode"; `get deep`
  reads IDLE. Restore: `cmd deviceidle unforce`, `dumpsys deviceidle disable deep`, `get deep` reads ACTIVE.
- Reproduced in runs 46195136387, 46196202935, 46196757442, 46197332805, 46197957240, 46198567559, 46199144167 and
  46199668235 (8 of 8).
- Lane 0 ran force-idle without enabling deep and printed "Unable to go deep idle; not enabled". The enable is the fix.
- `force-idle light` is refused ("Unable to go light idle; stopped at ACTIVE").
- Standby bucket: `cmd activity set-standby-bucket` and `am set-standby-bucket` have no effect (bucket stays 5).

### Upload entry

- FAB: `com.nextcloud.client:id/fab_main`, content description "Add or upload", bounds [248,484][304,540] (run
  46197332805).
- Menu items by resource id: `menu_upload_files` ("Upload files") and `menu_upload_from_app` ("Upload content from other
  apps") (run 46198567559). Other items: "Text document", "Folder", "Upload from camera".
- "Upload files" shows an in-app storage prompt first (`mediaReadOnly`, `allFilesAccess`) and then the device-storage
  browser (run 46199668235).
- "Upload content from other apps" opens the Android system picker (DocumentsUI), which showed "No items" with no device
  file (run 46199668235).
- The FAB hides while the list is scrolled down, so every FAB step scrolls to the top first (run 46199144167).

### Row locator

- The list rows use `com.nextcloud.client:id/Filename` (capital F). The lowercase `com.nextcloud.client:id/filename` is
  the recommended-thumbnail row (run 46199144167, a wrong match).
- Search does not return a file uploaded seconds earlier (run 46198567559, `nodes-search-results.json` has no rows). Search
  is not used to find seeds.

### Permission dialogs

- Notification dialog: `com.android.permissioncontroller:id/permission_deny_button` (run 46196757442).
- Storage dialog: `android:id/button3` "Don't ask" (run 46196757442). Both cleared by id in run 46197332805.

### Offline state

- With airplane mode on, the list shows the text "Server not available" (run 46199668235).
- Long-press on a row opens multi-select (a checkbox per row and "1 selected"), not a context menu (run 46199668235).

## Chunk threshold (source, confirmed by probe runs)

- Source: nextcloud/android-library at tag 2.27.0 (the version pinned by Nextcloud Android 35.1.0, gradle/libs.versions.toml
  androidLibraryVersion = "2.27.0"), file library/src/main/java/com/owncloud/android/lib/resources/files/
  ChunkedFileUploadRemoteOperation.kt. MIN_CHUNK_SIZE = 10240000; DEFAULT_CHUNK_SIZE = 40960000;
  chunkSize(onWifi, serverMax): when serverMax is unknown (<= 0), Wi-Fi gives DEFAULT and mobile gives MIN; otherwise
  max(serverMax, MIN).
- The app chunks when the file size is larger than chunkSize(...) (Nextcloud Android UploadFileOperation, fork tag 35.1.0,
  lines 692 and 1118).
- The server reports `chunked_upload.max_size = 104857600`, so the chunk size is the server maximum (104,857,600 bytes) on
  Wi-Fi and mobile alike.
- Confirmed by logcat: a 100,000,000-byte upload logged `normal upload` (run 46227877940, round 9). A 250,000,000-byte upload
  logged `chunked upload operation will be used` and three chunk PUTs with HTTP 201 of 104,857,600, 104,857,600 and
  40,284,800 bytes, then `MOVE .file` (runs 46228373586 and 46230187883, rounds 10 and 12).
- The earlier prediction of 40,960,000-byte chunks was wrong for this server; the source's server-maximum branch applies.

## Gates left deferred (probe cap reached)

- Offline queue for rename, move and delete (OFF-004, 008): the per-row "More menu" lists Rename, Move or copy and Delete
  (folder menu), and the app has an "Offline operations" queue. The queued behaviour was never observed, because the rename
  row was not reached in rounds 11 to 15.
- Keep-offline (OFF-007): the folder menu's Sync and Sync all items exist, and Sync was tapped (round 15). No server-side
  outcome was observed.
- Doze resume (OFF-006): deep idle is reproduced 8 of 8; the resume from idle is not isolated (round 12 ended idle before the
  restore).
- 503/500 (OFF-005): the fault proxy is built and unit-tested (15 tests) and was not exercised on the emulator.
- Throttled link (OFF-003): not measured (gsm shaping inconclusive in round 1).
- Mid-transfer drop (OFF-001, 002): decided, see the final verdicts below.

## Weak selectors

- Login WebView form: coordinates (carried over from Lane 0; runs 46177496994 onward). Mitigation: a dump and a screenshot
  before each tap, and an assertion on the result screen.
- Pull-to-refresh and list scroll: screen coordinates on the 320x640 emulator. Mitigation: the FAB and the row presence are
  asserted after each swipe.
- Row overflow button ("More menu"): located by its content description and its bounds on the same row as the name.
  Mitigation: the menu items are dumped and asserted before any action.

## Shared-state notes

- Probe-only facts that do not enter the lane: `run-as` is refused (not debuggable), so app-private files are not
  readable; `svc wifi` and `svc data` are rejected as cut primitives.

## Counts

- The lockfile warning ("npm warn reify invalid or damaged lockfile") and the ensure-harness-dist guard were not counted from
  the logs in this pass. The check job's verbose npm log holds the lockfile grep.

## Timings

- Probe job: round 8 (46199668235) about 4 min 40 s from creation to completion.
- Lane job: green run 46240498087 started 07:59:55 and completed 08:05:48 UTC, about 6 minutes in total. The per-step
  split was not measured.

## Final verdicts (green CI run 46240498087, head 2c99d46; confirmed on head 9949173, run 46241212626)

The lane job `p3-nc-offline-sync` passed on this run: the setup proofs exited 0, and the mid-transfer drop exited 0. The artifact `p3-nc-offline-sync-46240498087` holds `verdicts.json`, `drop-proofs.json`, `drop.log` and `infra.log`.

| Case          | Verdict  | Evidence                                                                                                                                            |
| ------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| P3-NC-OFF-001 | pass     | CI run 46240498087, `drop/` oracle: one intact 250,000,000-byte object, SHA-256 match, one filecache row, no zero-length remnant.                   |
| P3-NC-OFF-002 | pass     | CI run 46240498087, `drop/`: chunks of 104,857,600, 104,857,600 and 40,284,800 bytes, each HTTP 201 in order; the transfer directory is gone (404). |
| P3-NC-OFF-003 | deferred | Throttled link not measured: gsm shaping was inconclusive in probe round 1; no probe runs left. Probe runs 46228373586, 46230187883.                |
| P3-NC-OFF-004 | deferred | Offline rename, move and delete: the queued behaviour was never reached (rounds 11 to 15). Probe runs 46229551505, 46231733497, 46232390396.        |
| P3-NC-OFF-005 | deferred | 503/500 route: the fault proxy is built and unit-tested (15 tests), not exercised on the emulator.                                                  |
| P3-NC-OFF-006 | deferred | Doze: deep idle reproduced 8 of 8; resume from idle not isolated (round 12 ended idle before the restore). Probe run 46230187883.                   |
| P3-NC-OFF-007 | deferred | Keep-offline: the folder menu's Sync item exists; no server-side outcome observed. Probe runs 46231733497, 46232390396.                             |
| P3-NC-OFF-008 | deferred | Server delete with a queued offline rename: not reached. Probe runs 46229551505, 46231733497, 46232390396.                                          |

### Deviations (owner accepted)

- **Deferred kind.** The plan's verdicts are pass, expectedDefect and namedSkip. `deferred` is an extra kind for the owner's DONE-WITH-DEFERRALS exit: the probe cap was reached with these gates still open. Each deferred entry carries its reason and probe evidence.
- **Root-level file name.** The drop file is uploaded at the server root as `lane1-drop-<hex>` (no extension), not in a `lane1-<case>-<hex>` folder. The name matches the lane's sweep pattern, so the final sweep removes any survivor. The upload goes through the local browser from the root, so a per-case folder would need extra navigation that the probes did not exercise.

### CI history for the drop (for the record)

- Run 46234143915: drop passed all eight steps; the job was red on the infrastructure login (fixed later).
- Runs 46236099316, 46237082907, 46238307943, 46239426061: red; the causes were the account reuse order, the first-run screen covered by the notification prompt, the FAB behind the prompt, and a second deny-button id (`permission_deny_and_dont_ask_again_button`, seen in run 46239426061's `drop/001-no-fab.xml`). All are TEST BUGs (selector and state handling), not product defects.
- Run 46240498087 (head 2c99d46): green.
- Run 46241212626 (head 9949173, the evidence-doc commit): the same code, confirming the verdicts.
