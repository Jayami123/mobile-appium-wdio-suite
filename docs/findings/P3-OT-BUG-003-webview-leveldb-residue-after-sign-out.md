# P3-OT-BUG-003: task text stays in the WebView leveldb log after sign out everywhere

Status: PRODUCT BUG candidate with two observations (expected-defect marker `P3-OT-BUG-003` in `tests/lane-opentodo/lane3/leak-001.spec.ts`). The residue is an uncompacted LevelDB residue in the WebView profile; the compaction question is still open (job `p3-ot-l3-disc-i`), so no verdict uses the wording "documented limit".

Evidence (two observations of the case's own spec, `p3-ot-l3-leak001`):

- run 48071654796 (head 8f4fec0): sentinel task shown, `POST /api/v1/me/sign-out-everywhere` answered 204, relaunch, raw-byte scan: the sentinel only in `app_webview/Default/IndexedDB/http_10.0.2.2_18082.indexeddb.leveldb/000003.log`.
- run 48078836729 (head 6aca110): the same file, the same finding.

Local Storage, Cookies and shared_prefs held nothing; Cache, Service Worker CacheStorage and GPUCache were absent (both runs).

Compaction result (run 48096529207, job `p3-ot-l3-disc-i`): after 400 bulk tasks, a relaunch and a 240 s sync wait the sentinel is still in `000003.log` and in no other file: the log was not compacted in that run.

Not yet known in general: whether LevelDB compacts the log later on other runs. Job `p3-ot-l3-disc-i` samples the directory after 60 s and after 400 bulk tasks; its result decides whether the residue persists or is compacted away.

Marker: `expectDefect("P3-OT-BUG-003", ...)` in the LEAK-001 spec. While the residue exists the labelled assertion fails and the case passes; when the residue is gone the marker fails the case (DefectGone) so it is removed on purpose.
