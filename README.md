# mobile-appium-wdio-suite

## Scaffold (P3 Lane 0)

Mobile suite for Element X Android, OpenTodo Android and Artefact on the Android emulator, with Appium 3.9.1 and WebdriverIO 10.2.0.
The three smokes (`P3-EX-SMOKE-001`, `P3-OT-SMOKE-001`, `P3-AF-SMOKE-001`) use the WebdriverIO test runner. CI runs the
OpenTodo and Artefact ones; the Element X one is kept in the repo and not run, because of a product bug. Their evidence is in
[docs/evidence/p3-spike-v2.md](docs/evidence/p3-spike-v2.md). An earlier Nextcloud and Joplin foundation smoke stays in
the repo.
The Bitwarden Android lane (against Vaultwarden over https) is a spike, not a smoke: it answers feasibility gates, claims no case id and has no row in the pass table. Its evidence is in
[docs/evidence/p3-bw-spike.md](docs/evidence/p3-bw-spike.md).
The backend is the harness at `v0.6.17`. Working rules are in [CLAUDE.md](CLAUDE.md). The run guide is
[docs/running.md](docs/running.md). Live evidence and gate verdicts are in
[docs/evidence/lane0-spike.md](docs/evidence/lane0-spike.md).

## Pass table

A case is listed after two green CI runs of the same spec.

| Case            | App                     | What passes                                                                                                                                                 | Green runs                                                                            |
| --------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| P3-OT-SMOKE-001 | OpenTodo v1.11.0        | Connect through the plain-http warning, sign in as the seeded owner, open Settings                                                                          | 47493519940, 47494056503                                                              |
| P3-OT-SMOKE-002 | OpenTodo v1.11.0        | Create a task in the app and find it once on the server                                                                                                     | 47578157011 (attempts 1-6, 5-of-5 on d185412)                                         |
| P3-OT-SMOKE-003 | OpenTodo v1.11.0        | A task seeded through REST appears in the app                                                                                                               | 47578157011 (attempts 1-6, 5-of-5 on d185412)                                         |
| P3-OT-SESS-001  | OpenTodo v1.11.0        | Sign out everywhere ends the session, app open and in the background (IndexedDB log residue noted)                                                          | 47578157011 (attempts 1-6, 5-of-5 on d185412)                                         |
| P3-OT-SESS-002  | OpenTodo v1.11.0        | A deactivated member's device shows the sign-in and its queued edit is lost                                                                                 | 47578157011 (attempts 1-6, 5-of-5 on d185412)                                         |
| P3-OT-SESS-004  | OpenTodo v1.11.0        | An old session answers 401 after a password change                                                                                                          | 47578157011 (attempts 1-6, 5-of-5 on d185412)                                         |
| P3-OT-SESS-005  | OpenTodo v1.11.0        | Change server clears the data directory and the schedule                                                                                                    | 47578157011 (attempts 1-6, 5-of-5 on d185412)                                         |
| P3-OT-IDOR-001  | OpenTodo v1.11.0        | Another user's private project never reaches the device                                                                                                     | 47578157011 (attempts 1-6, 5-of-5 on d185412)                                         |
| P3-OT-IDOR-003  | OpenTodo v1.11.0        | green (REST half only); app-side link list not found, on BACKLOG. A revoked public link answers 404                                                         | 47578157011 (attempts 1-6, 5-of-5 on d185412)                                         |
| P3-OT-LINK-001  | OpenTodo v1.11.0        | A forged opentodo://sso link redeems nothing                                                                                                                | 47578157011 (attempts 1-6, 5-of-5 on d185412)                                         |
| P3-OT-LINK-002  | OpenTodo v1.11.0        | Dangerous link schemes in a note never open                                                                                                                 | 47578157011 (attempts 1-6, 5-of-5 on d185412)                                         |
| P3-OT-SESS-003  | OpenTodo v1.11.0        | partial: the wipe oracle cannot tell a wipe from a kept copy (leveldb residue, cookie lost on a cold start); runs 47574727281, 47575841888, 47576652792     | none                                                                                  |
| P3-OT-IDOR-002  | OpenTodo v1.11.0        | partial: the Today row is not exposed in page-source; runs 47573901608, 47574727281, 47575841888                                                            | none                                                                                  |
| P3-OT-MASVS-001 | OpenTodo v1.11.0        | Local data holds no password or token in plaintext                                                                                                          | pending owner re-runs (counted runs 1-3 green: 47616476964, 47617296948, 47618080559) |
| P3-OT-MASVS-003 | OpenTodo v1.11.0        | The log holds no password or token                                                                                                                          | pending owner re-runs (same runs)                                                     |
| P3-OT-FILE-001  | OpenTodo v1.11.0        | green (single URI only): `am` can send one URI extra, so the 100-image part is not covered; a hostile content URI is handled without a crash                | pending owner re-runs (same runs)                                                     |
| P3-OT-NET-001   | OpenTodo v1.11.0        | Offline queue reaches the server once after restore                                                                                                         | pending owner re-runs (same runs)                                                     |
| P3-OT-NET-002   | OpenTodo v1.11.0        | Server errors and cut connections leave the app usable                                                                                                      | pending owner re-runs (same runs)                                                     |
| P3-OT-STATE-001 | OpenTodo v1.11.0        | expected defect P3-OT-BUG-2 (PRODUCT BUG, not reported upstream): the typed quick-add text is lost on rotation. Guards green: dialog open, no crash, no 5xx | runs 47615556303, 47616476964, 47617296948, 47618080559                               |
| P3-OT-STATE-002 | OpenTodo v1.11.0        | An unsaved edit survives memory trim and process death, no half edit                                                                                        | pending owner re-runs (same runs)                                                     |
| P3-OT-RACE-001  | OpenTodo v1.11.0        | A held request reset by the proxy gives one task                                                                                                            | pending owner re-runs (same runs)                                                     |
| P3-OT-RACE-002  | OpenTodo v1.11.0        | Two taps give one task                                                                                                                                      | pending owner re-runs (same runs)                                                     |
| P3-OT-A11Y-001  | OpenTodo v1.11.0        | Every control has a name on Inbox, Today, Upcoming and the add dialog                                                                                       | pending owner re-runs (counted runs 2-3 green)                                        |
| P3-OT-A11Y-002  | OpenTodo v1.11.0        | font scale 2.0 half green; touch targets: expected defect P3-OT-BUG-1 (PRODUCT BUG under 24 dp, not reported upstream); 24 to 48 dp listed as observations  | runs 47615556303, 47616476964, 47617296948, 47618080559                               |
| P3-OT-A11Y-003  | OpenTodo v1.11.0        | Text contrast in light and dark themes                                                                                                                      | pending owner re-runs (same runs)                                                     |
| P3-OT-VIS-001   | OpenTodo v1.11.0        | Light theme screens match the committed baselines                                                                                                           | pending owner re-runs (counted runs 2-3 green)                                        |
| P3-OT-VIS-002   | OpenTodo v1.11.0        | Dark theme screens match the committed baselines                                                                                                            | pending owner re-runs (same runs)                                                     |
| P3-OT-MASVS-002 | OpenTodo v1.11.0        | partial: encryption setup, Next does not advance on the passphrase form (open question: product or test); runs 47616476964, 47617296948, 47618080559        | none                                                                                  |
| P3-AF-SMOKE-001 | Artefact v3.0.0-beta.11 | Open a generated PDF from the file list through the system picker and see it in the viewer                                                                  | 47566034207 (6 green jobs on head 9053edc)                                            |
| P3-EX-SMOKE-001 | Element X v26.11.1      | blocked by PRODUCT BUG P3-EX-BUG-001; no pass is claimed                                                                                                    | none                                                                                  |

[P3-OT-BUG-1](docs/findings/P3-OT-BUG-1-opentodo-touch-targets-under-24-dp.md) and [P3-OT-BUG-2](docs/findings/P3-OT-BUG-2-opentodo-quick-add-text-lost-on-rotation.md): OpenTodo product bugs, not reported upstream.

[P3-EX-BUG-001](docs/findings/P3-EX-BUG-001-element-x-main-thread-hang-after-login.md): Element X's main thread hangs right after login.

## History

An earlier Nextcloud and Joplin offline-sync lane was retired; its code stays in git history.
