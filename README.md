# mobile-appium-wdio-suite

## Scaffold (P3 Lane 0)

Mobile suite for Element X Android and OpenTodo Android on the Android emulator, with Appium 3.9.1 and WebdriverIO 10.2.0.
The two smokes (`P3-EX-SMOKE-001`, `P3-OT-SMOKE-001`) run on the WebdriverIO test runner; their evidence is in
[docs/evidence/p3-spike-v2.md](docs/evidence/p3-spike-v2.md). An earlier Nextcloud and Joplin foundation smoke stays in
the repo.
The backend is the harness at `v0.6.16`. Working rules are in [CLAUDE.md](CLAUDE.md). The run guide is
[docs/running.md](docs/running.md). Live evidence and gate verdicts are in
[docs/evidence/lane0-spike.md](docs/evidence/lane0-spike.md).

## Pass table

A case is listed after two green CI runs of the same spec.

| Case            | App              | What passes                                                                        | Green runs               |
| --------------- | ---------------- | ---------------------------------------------------------------------------------- | ------------------------ |
| P3-OT-SMOKE-001 | OpenTodo v1.11.0 | Connect through the plain-http warning, sign in as the seeded owner, open Settings | 47493519940, 47494056503 |

`P3-EX-SMOKE-001` (Element X) is not listed: it passed once and failed the next run, and is being measured.

## History

An earlier Nextcloud and Joplin offline-sync lane was retired; its code stays in git history.
