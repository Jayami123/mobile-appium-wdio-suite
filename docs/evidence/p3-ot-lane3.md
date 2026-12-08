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
