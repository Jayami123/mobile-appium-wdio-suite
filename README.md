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

| Case            | App                     | What passes                                                                                | Green runs                                 |
| --------------- | ----------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------ |
| P3-OT-SMOKE-001 | OpenTodo v1.11.0        | Connect through the plain-http warning, sign in as the seeded owner, open Settings         | 47493519940, 47494056503                   |
| P3-AF-SMOKE-001 | Artefact v3.0.0-beta.11 | Open a generated PDF from the file list through the system picker and see it in the viewer | 47566034207 (6 green jobs on head 9053edc) |
| P3-BW-SMOKE-001 | Bitwarden 2026.11.1     | Log in to Vaultwarden, create a login item, lock, unlock, and see the item                 | pending owner re-runs                      |
| P3-EX-SMOKE-001 | Element X v26.11.1      | blocked by PRODUCT BUG P3-EX-BUG-001; no pass is claimed                                   | none                                       |

[P3-EX-BUG-001](docs/findings/P3-EX-BUG-001-element-x-main-thread-hang-after-login.md): Element X's main thread hangs right after login.

## History

An earlier Nextcloud and Joplin offline-sync lane was retired; its code stays in git history.
