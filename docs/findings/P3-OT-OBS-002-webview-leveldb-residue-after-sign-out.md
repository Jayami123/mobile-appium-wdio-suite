# P3-OT-OBS-002: task text stays in the WebView leveldb log after sign out everywhere

Status: OBSERVATION (candidate). Not a product bug yet; the compaction question is open.

Evidence: CI run 48071654796, job `p3-ot-l3-leak001` (case, red as designed) and the earlier discovery runs 47750564095, 47754081620 and 48069404970 (job `p3-ot-l3-disc-h`, `disc-i`). After `POST /api/v1/me/sign-out-everywhere` (204) and a relaunch, the sentinel task title was found only in `app_webview/Default/IndexedDB/http_10.0.2.2_18082.indexeddb.leveldb/000003.log` (2 to 4 hits). Local Storage, Cookies and shared_prefs held nothing; Cache, Service Worker CacheStorage and GPUCache were absent.

What is not known: whether LevelDB compacts the log away later (job `p3-ot-l3-disc-i` samples the directory at 60 s and after 400 bulk tasks). The app clears local data with Dexie `clear()` (docs/security/limits.md documents the IndexedDB limit).

Next: a second observation of the case job, and the compaction result of `disc-i`. Any product bug claim waits for both.
