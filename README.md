# mobile-appium-wdio-suite

## Scaffold (P3 Lane 0)

Mobile suite for Element X Android, OpenTodo Android and Artefact on the Android emulator, with Appium 3.9.1 and WebdriverIO 10.2.0.
The three smokes (`P3-EX-SMOKE-001`, `P3-OT-SMOKE-001`, `P3-AF-SMOKE-001`) use the WebdriverIO test runner. CI runs the
OpenTodo and Artefact ones; the Element X one is kept in the repo and not run, because of a product bug. Their evidence is in
[docs/evidence/p3-spike-v2.md](docs/evidence/p3-spike-v2.md). An earlier Nextcloud and Joplin foundation smoke stays in
the repo.
The Bitwarden Android lane (against Vaultwarden over https) has one smoke, `P3-BW-SMOKE-001` (create a login item, lock, unlock), and a lane 1 case list for lock, session, IDOR and race checks. Its evidence is in
[docs/evidence/p3-bw-lane1.md](docs/evidence/p3-bw-lane1.md); the earlier feasibility spike is in [docs/evidence/p3-bw-spike.md](docs/evidence/p3-bw-spike.md).
The backend is the harness at `v0.6.17`. Working rules are in [CLAUDE.md](CLAUDE.md). The run guide is
[docs/running.md](docs/running.md). Live evidence and gate verdicts are in
[docs/evidence/lane0-spike.md](docs/evidence/lane0-spike.md).

## Pass table

A case is listed after two green CI runs of the same spec.

| Case            | App                     | What passes                                                                                                                                             | Green runs                                         |
| --------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| P3-OT-SMOKE-001 | OpenTodo v1.11.0        | Connect through the plain-http warning, sign in as the seeded owner, open Settings                                                                      | 47493519940, 47494056503                           |
| P3-OT-SMOKE-002 | OpenTodo v1.11.0        | Create a task in the app and find it once on the server                                                                                                 | 47578157011 (attempts 1-6, 5-of-5 on d185412)      |
| P3-OT-SMOKE-003 | OpenTodo v1.11.0        | A task seeded through REST appears in the app                                                                                                           | 47578157011 (attempts 1-6, 5-of-5 on d185412)      |
| P3-OT-SESS-001  | OpenTodo v1.11.0        | Sign out everywhere ends the session, app open and in the background (IndexedDB log residue noted)                                                      | 47578157011 (attempts 1-6, 5-of-5 on d185412)      |
| P3-OT-SESS-002  | OpenTodo v1.11.0        | A deactivated member's device shows the sign-in and its queued edit is lost                                                                             | 47578157011 (attempts 1-6, 5-of-5 on d185412)      |
| P3-OT-SESS-004  | OpenTodo v1.11.0        | An old session answers 401 after a password change                                                                                                      | 47578157011 (attempts 1-6, 5-of-5 on d185412)      |
| P3-OT-SESS-005  | OpenTodo v1.11.0        | Change server clears the data directory and the schedule                                                                                                | 47578157011 (attempts 1-6, 5-of-5 on d185412)      |
| P3-OT-IDOR-001  | OpenTodo v1.11.0        | Another user's private project never reaches the device                                                                                                 | 47578157011 (attempts 1-6, 5-of-5 on d185412)      |
| P3-OT-IDOR-003  | OpenTodo v1.11.0        | green (REST half only); app-side link list not found, on BACKLOG. A revoked public link answers 404                                                     | 47578157011 (attempts 1-6, 5-of-5 on d185412)      |
| P3-OT-LINK-001  | OpenTodo v1.11.0        | A forged opentodo://sso link redeems nothing                                                                                                            | 47578157011 (attempts 1-6, 5-of-5 on d185412)      |
| P3-OT-LINK-002  | OpenTodo v1.11.0        | Dangerous link schemes in a note never open                                                                                                             | 47578157011 (attempts 1-6, 5-of-5 on d185412)      |
| P3-OT-SESS-003  | OpenTodo v1.11.0        | partial: the wipe oracle cannot tell a wipe from a kept copy (leveldb residue, cookie lost on a cold start); runs 47574727281, 47575841888, 47576652792 | none                                               |
| P3-OT-IDOR-002  | OpenTodo v1.11.0        | partial: the Today row is not exposed in page-source; runs 47573901608, 47574727281, 47575841888                                                        | none                                               |
| P3-AF-SMOKE-001 | Artefact v3.0.0-beta.11 | Open a generated PDF from the file list through the system picker and see it in the viewer                                                              | 47566034207 (6 green jobs on head 9053edc)         |
| P3-AF-SMOKE-002 | Artefact v3.0.0-beta.11 | edit text in a DOCX, `Save as` DOCX, valid zip with the typed text, picked file unchanged                                                               | 47620614048 (5 of 5 owner re-runs on head 4c4c8e9) |
| P3-AF-FILE-001  | Artefact v3.0.0-beta.11 | 20 picker variants (4 formats) and 24 intent routes, no crash, source unchanged, pinned errors                                                          | 47620614048 (5 of 5 owner re-runs on head 4c4c8e9) |
| P3-AF-FILE-002  | Artefact v3.0.0-beta.11 | 5,000 pages and 8 MiB open; the 64 MiB DOCX is an expected failure of [P3-AF-BUG-001](docs/findings/P3-AF-BUG-001-docx-inflation-memory-kill.md)        | 47620614048 (5 of 5 owner re-runs on head 4c4c8e9) |
| P3-AF-KILL-001  | Artefact v3.0.0-beta.11 | kill during `Export as PDF`; mid-write not proven (export about 30 ms); no invalid output left, source unchanged                                        | 47620614048 (5 of 5 owner re-runs on head 4c4c8e9) |
| P3-AF-KILL-002  | Artefact v3.0.0-beta.11 | kill after leaving Draw, picked PDF unchanged, kept PDFs valid, file reopens                                                                            | 47620614048 (5 of 5 owner re-runs on head 4c4c8e9) |
| P3-AF-STATE-001 | Artefact v3.0.0-beta.11 | text box keeps its text once after landscape and back                                                                                                   | 47620614048 (5 of 5 owner re-runs on head 4c4c8e9) |
| P3-AF-STATE-002 | Artefact v3.0.0-beta.11 | after a system process death the app starts again, no corrupt file, source unchanged (no autosave is a design pin)                                      | 47620614048 (5 of 5 owner re-runs on head 4c4c8e9) |
| P3-AF-RACE-001  | Artefact v3.0.0-beta.11 | a double tap on `Export as PDF` writes two files, an expected failure of [P3-AF-BUG-002](docs/findings/P3-AF-BUG-002-double-export-two-files.md)        | 47620614048 (5 of 5 owner re-runs on head 4c4c8e9) |
| P3-BW-SMOKE-001 | Bitwarden 2026.11.1     | Log in to Vaultwarden, create a login item, lock, unlock, and see the item                                                                              | 47620378483 (5 of 5 owner re-runs on 9687579)      |
| P3-BW-LOCK-001  | Bitwarden 2026.11.1     | The lock survives a background kill and a force-stop                                                                                                    | 47620378483 (5 of 5 owner re-runs on 9687579)      |
| P3-BW-LOCK-002  | Bitwarden 2026.11.1     | The session timeout locks on background (Immediately), and not on the default                                                                           | 47620378483 (5 of 5 owner re-runs on 9687579)      |
| P3-BW-LOCK-003  | Bitwarden 2026.11.1     | The wrong-unlock counter survives process death and logs out on the 5th                                                                                 | 47620378483 (5 of 5 owner re-runs on 9687579)      |
| P3-BW-SESS-001  | Bitwarden 2026.11.1     | A server-side security-stamp reset signs the app out                                                                                                    | 47620378483 (5 of 5 owner re-runs on 9687579)      |
| P3-BW-SESS-002  | Bitwarden 2026.11.1     | TOTP two-step: wrong code refused, right code accepted, replay refused                                                                                  | 47620378483 (5 of 5 owner re-runs on 9687579)      |
| P3-BW-SESS-003  | Bitwarden 2026.11.1     | The login rate limit answers 429 with no retry loop, then recovers                                                                                      | 47620378483 (5 of 5 owner re-runs on 9687579)      |
| P3-BW-IDOR-001  | Bitwarden 2026.11.1     | Another user's cipher never reaches the app or its data                                                                                                 | 47620378483 (5 of 5 owner re-runs on 9687579)      |
| P3-BW-RACE-001  | Bitwarden 2026.11.1     | A stale edit is refused and the server keeps the API version                                                                                            | 47620378483 (5 of 5 owner re-runs on 9687579)      |
| P3-BW-RACE-002  | Bitwarden 2026.11.1     | Double Save and Save then kill never create two ciphers                                                                                                 | 47620378483 (5 of 5 owner re-runs on 9687579)      |
| P3-EX-SMOKE-001 | Element X v26.11.1      | blocked by PRODUCT BUG P3-EX-BUG-001; no pass is claimed                                                                                                | none                                               |

[P3-EX-BUG-001](docs/findings/P3-EX-BUG-001-element-x-main-thread-hang-after-login.md): Element X's main thread hangs right after login.

Artefact lane 1 (evidence: [docs/evidence/p3-af-lane1.md](docs/evidence/p3-af-lane1.md), plan: [docs/plans/2026-12-06-p3-af-lane1.md](docs/plans/2026-12-06-p3-af-lane1.md)). These rows are green: "47620614048, 5 of 5 owner re-runs on 4c4c8e9". The two bug rows pass as expected failures of their findings. Findings:
[P3-AF-BUG-001](docs/findings/P3-AF-BUG-001-docx-inflation-memory-kill.md) (the app is killed for memory on a DOCX that inflates to 64 MiB) and
[P3-AF-BUG-002](docs/findings/P3-AF-BUG-002-double-export-two-files.md) (a double tap on `Export as PDF` writes two files).

## History

An earlier Nextcloud and Joplin offline-sync lane was retired; its code stays in git history.
