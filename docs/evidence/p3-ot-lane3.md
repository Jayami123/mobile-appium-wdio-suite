# P3 OpenTodo lane 3: evidence

Running log. Plan note: docs/plans/2026-12-07-p3-ot-lane3.md. Branch `feat/2026-12-07-p3-ot-lane3`.

## Run table

| Run         | Head    | Kind             | Result                                                                                                                                                                                                  |
| ----------- | ------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 47750564095 | bd946d1 | discovery        | SYNC-002 clock moved; app op about -57 s from the server; the runner's later op won. SYNC-001 false positive (seeded op matched)                                                                        |
| 47753265625 | 57fd772 | discovery        | INTENT-001 and BACKUP-001 sender not installed (START -92)                                                                                                                                              |
| 47754081620 | 3d38d74 | discovery        | intent: PushReceiver dispatched; non-exported receivers not dispatched; AlarmActivity -92. BACKUP: resource lookup failed, bmgr control backed up, OpenTodo refused                                     |
| 48069404970 | 7c27b89 | discovery        | SYNC-003 app half proven (both edits on the server, 409 body_changed, PUT 405, nothing changed) in disc-e; encrypted typing: form not reached                                                           |
| 48078836729 | 6aca110 | case             | green: SYNC-003 (first counted run); red: LEAK-001 (second observation, same finding); red: SYNC-002 (all rows, no app op)                                                                              |
| 48071654796 | 8f4fec0 | case + discovery | green: INTENT-001 (4 rows), BACKUP-001 (5 rows). red as designed: LEAK-001. test bugs: SYNC-002 (all rows), disc-i, disc-k, disc-n. disc-a (SYNC-001) green as a probe with no app op in three variants |

## Counted runs (case jobs)

A counted run is a run of a permanent case job whose final spec logic ran. Two counted green runs are needed for a green case; a known bug is held by its marker (two observations) and its evidence is in docs/findings.

| Case             | Job                | Run 48071654796 (8f4fec0)   | Run 48078836729 (6aca110)              | Run 48085040902 (523e42d)            | Run 48091453255 (c00dd99)                                 | Run 48096529207 (e036c6f)                                               | Status                                                                                                                        |
| ---------------- | ------------------ | --------------------------- | -------------------------------------- | ------------------------------------ | --------------------------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| P3-OT-INTENT-001 | p3-ot-l3-intent001 | green (4 rows)              | not in run                             | not in run                           | not in run                                                | green (4 rows)                                                          | green (4 rows)                                                                                                                | green, 3 counted runs                                 |
| P3-OT-BACKUP-001 | p3-ot-l3-backup001 | green (5 rows)              | not in run                             | not in run                           | not in run                                                | green (5 rows)                                                          | green (5 rows)                                                                                                                | green, 3 counted runs                                 |
| P3-OT-LEAK-001   | p3-ot-l3-leak001   | red, sentinel in 000003.log | red, same finding (no marker yet)      | not in run                           | not in run                                                | green (marker holds, the labelled assertion fails as expected)          | green (marker holds again)                                                                                                    | known bug P3-OT-BUG-003, held by its marker in 2 runs |
| P3-OT-SYNC-002   | p3-ot-l3-sync002   | not in run                  | red (no op, before the key-code route) | red (no op with key codes, no Enter) | red (harness: header read-back, a gate that proved wrong) | green, 3 rows (ts gap -4122, -4120, -5695 ms; final title the runner's) | green, 3 rows (ts gap -4121, -4117, -5555 ms; final title the runner's)                                                       | 2 counted green runs                                  |
| P3-OT-SYNC-003   | p3-ot-l3-sync003   | not in run                  | green (first counted)                  | not in run                           | not in run                                                | not in run                                                              | green                                                                                                                         | 2 counted green runs                                  |
| P3-OT-SYNC-001   | p3-ot-l3-sync001   | not in run (discovery only) | discovery (no op)                      | discovery (no op)                    | discovery (no op, Enter route)                            | discovery: app op with the new value in all four variants               | first case run: variants 1, 2, 3 green; 3b red (app title op not on the server; the deletion gate of 3b is pushed in d4b45c9) | not counted (first case run red on 3b)                |

Oracle check of the SYNC-002 run 48096529207: the aheadMs and final-title assertions are reached in each row (the log lines `app op ts minus serverTime ms` and `final title is the runner's` are printed before the assertions); the +10 row asserts the bound, the -10 and control rows assert the final value.

## Case status

| Case                                               | Status                                                                                                                                        | Evidence                                                                      |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| P3-OT-INTENT-001                                   | 3 counted green runs (48071654796, 48096529207, 48103372590)                                                                                  | the correct-token control is a namedSkip                                      |
| P3-OT-BACKUP-001                                   | 3 counted green runs (48071654796, 48096529207, 48103372590)                                                                                  | static and dynamic rows                                                       |
| P3-OT-LEAK-001                                     | known bug P3-OT-BUG-003, marker held in runs 48096529207 and 48103372590                                                                      | finding docs/findings/P3-OT-BUG-003-webview-leveldb-residue-after-sign-out.md |
| P3-OT-SYNC-002                                     | 2 counted green runs (48096529207, 48103372590): the op gate and the ts and final-title oracles ran in each row                               | -                                                                             |
| P3-OT-SYNC-003                                     | 2 counted green runs (48078836729, 48103372590)                                                                                               | -                                                                             |
| P3-OT-SYNC-001                                     | first case run (48103372590): variants 1, 2, 3 green; 3b red (no app op on the server, the task deleted in the app); 3b gate now the deletion | not counted                                                                   |
| P3-OT-LEAK-002                                     | PARTIAL                                                                                                                                       | Recents pixel difference recorded (39%); no text check                        |
| P3-OT-NOTIF-001                                    | in progress                                                                                                                                   | reminder route and Today list not proven                                      |
| Encrypted variants (LEAK-001, NOTIF-001, LEAK-002) | in progress                                                                                                                                   | the encrypted form is not reached on this image yet; not dropped              |

## Not claimed

No case is claimed as a product bug. No known-bug marker exists in lane 3. No finding is filed except the candidate observation above.

## Compaction (question of P3-OT-BUG-003)

Run 48096529207, discovery `p3-ot-l3-disc-i`: after the sign out, a 60 s idle, a relaunch, 400 bulk tasks (201 each), a sign in and a 240 s wait, a relaunch and a scan: the sentinel is still in `000003.log` (4 hits) and in no other file. The LevelDB directory listing in the probe returned one line (the `ls -l` of that path did not list the files; the raw-byte scans did). So in this run the log was NOT compacted away. One run: the answer is "not compacted in this run", not a verdict on the fix.

## Run 48103372590 (8a11093), finished probes

- disc-k (NOTIF-001, plain): the Today dump lists both reminder tasks (`<title> 16:22`). The run used the OLD reminder selector of 8a11093 (no 'Add reminder' control, STOP for both tasks); the shelf holds no reminder (PIN exit status 0, keyguard showing). The new route (38feb31: the exact 'Reminder' button and its popover dump) has NOT run yet.
- disc-b (plain sign out, d3a): the account menu's Sign out, the dialog's Sign out, the sign-in form shown after the tap. The scan after the relaunch holds the sentinel only in `000003.log` (4 hits); Local Storage, Cookies and shared_prefs clean; Cache, CacheStorage and GPUCache absent.
- disc-i (compaction, d3c): the screen after the relaunch was a WebView without text (still loading); the probe stopped with a labelled note. This run gives no compaction answer; run 48096529207 answered 'not compacted in that run'.
- disc-d and disc-f (encrypted V0 to V2): every variant stopped 'the encryption page title is gone after TAB'. Root cause (run 48103372590 dumps): the first passphrase field [16,384][304,422] lies under the bottom bar 'Primary destinations' [12,360][308,426]; the tap at its centre hit the 'Upcoming' tab [161,365][231,421]. The keys were never typed into the field. Fixed in 9f05e72 (scroll the field above the bar, then tap it); not run yet.
- disc-g (encrypted V3 and V4): the same stop; not run after the fix.
- disc-commit-b (back-once): red on a strict selector; fixed in 3636d21; not run after the fix.
- Commit probe (run 48103372590, variants enter-66, numpad-160, back-to-list): no app op reached the server in those variants, while the sync001 and sync002 cases did reach it with Enter (keyevent 66). The reason is unexplained. Enter is proven by the counted sync cases, so the commit-probe jobs and the d10 spec were removed from the PR. This finding stays here; the probe code is not on the PR.
- disc-n (typing): variant C started on Upcoming for the same reason; not run after the fix.
