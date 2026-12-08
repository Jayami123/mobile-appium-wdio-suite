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

| Case             | Job                | Run 48071654796 (8f4fec0)   | Run 48078836729 (6aca110)              | Run 48085040902 (523e42d)               | Run 48091453255 (c00dd99)                                 | Run 48096529207 (e036c6f)                                                                          | Status                                      |
| ---------------- | ------------------ | --------------------------- | -------------------------------------- | --------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| P3-OT-INTENT-001 | p3-ot-l3-intent001 | green (4 rows)              | not in run                             | not in run                              | not in run                                                | green (4 rows)                                                                                     | green, 2 counted runs                       |
| P3-OT-BACKUP-001 | p3-ot-l3-backup001 | green (5 rows)              | not in run                             | not in run                              | not in run                                                | green (5 rows)                                                                                     | green, 2 counted runs                       |
| P3-OT-LEAK-001   | p3-ot-l3-leak001   | red, sentinel in 000003.log | red, same finding (no marker yet)      | not in run                              | not in run                                                | green (marker holds; the labelled assertion fails as expected)                                     | known bug P3-OT-BUG-003, held by its marker |
| P3-OT-SYNC-002   | p3-ot-l3-sync002   | not in run                  | red (no op, before the key-code route) | red (no op with key codes and no Enter) | red (harness: header read-back, a gate that proved wrong) | green, 3 rows (-10, +10, control): ts gap -4122, -4120, -5695 ms; final title is the runner's      | 1 counted green run; second needed          |
| P3-OT-SYNC-003   | p3-ot-l3-sync003   | not in run                  | green (first counted)                  | not in run                              | not in run                                                | not in run                                                                                         | 1 counted green run; second needed          |
| P3-OT-SYNC-001   | p3-ot-l3-sync001   | not in run (discovery only) | discovery (no op)                      | discovery (no op)                       | discovery (no op, Enter route)                            | discovery: app op with the new value in all four variants; the case job runs first in the next run | not yet counted                             |

Oracle check of the SYNC-002 run 48096529207: the aheadMs and final-title assertions are reached in each row (the log lines `app op ts minus serverTime ms` and `final title is the runner's` are printed before the assertions); the +10 row asserts the bound, the -10 and control rows assert the final value.

## Case status

| Case                                               | Status                      | Evidence                                                                                                                         |
| -------------------------------------------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| P3-OT-INTENT-001                                   | guard held (case job green) | run 48071654796; the correct-token control is a namedSkip                                                                        |
| P3-OT-BACKUP-001                                   | guard held (case job green) | run 48071654796; static and dynamic rows                                                                                         |
| P3-OT-LEAK-001                                     | red as designed             | run 48071654796; sentinel in the leveldb log; second observation needed; OBS candidate docs/findings/P3-OT-BUG-003               |
| P3-OT-SYNC-002                                     | test bug being fixed        | the app's title edit did not register in the discovery route; fixed by removing the blur key and reading the edit back (round 9) |
| P3-OT-SYNC-003                                     | guard held (case job added) | discovery run 48069404970: the full app half and the REST refusal are proven                                                     |
| P3-OT-SYNC-001                                     | in progress                 | no app op in three variants (run 48071654796); keycode title typing is the next test                                             |
| P3-OT-LEAK-002                                     | PARTIAL                     | Recents pixel difference recorded (39%); no text check                                                                           |
| P3-OT-NOTIF-001                                    | in progress                 | reminder route and Today list not proven                                                                                         |
| Encrypted variants (LEAK-001, NOTIF-001, LEAK-002) | in progress                 | the encrypted form is not reached on this image yet; not dropped                                                                 |

## Not claimed

No case is claimed as a product bug. No known-bug marker exists in lane 3. No finding is filed except the candidate observation above.

## Compaction (question of P3-OT-BUG-003)

Run 48096529207, discovery `p3-ot-l3-disc-i`: after the sign out, a 60 s idle, a relaunch, 400 bulk tasks (201 each), a sign in and a 240 s wait, a relaunch and a scan: the sentinel is still in `000003.log` (4 hits) and in no other file. The LevelDB directory listing in the probe returned one line (the `ls -l` of that path did not list the files; the raw-byte scans did). So in this run the log was NOT compacted away. One run: the answer is "not compacted in this run", not a verdict on the fix.
