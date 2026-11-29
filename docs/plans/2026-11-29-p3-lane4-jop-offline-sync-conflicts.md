# P3 Lane 4: Joplin offline sync and conflicts (jop-offline-sync-conflicts)

Plan source: P3 master plan v2.0, Lane 4. CI job: `p3-jop-offline-sync-conflicts`. Branch: `feat/2026-11-29-p3-lane4-jop-offline-sync-conflicts`. Probe branch (never merged): `chore/2026-11-29-p3-lane4-live-probe`, PR #4.

## Scope

Nine cases, P3-JOP-SYNC-001 to P3-JOP-SYNC-009, on the Joplin Android app against the pinned harness Nextcloud (WebDAV sync root `/remote.php/dav/files/qa-owner/Joplin`). E2EE stays off (Lane 5). No Nextcloud app cases (Lane 1 and Lane 3). No harness, fork or APK change.

## What this PR contains

- `src/oracles/jop-sync-items.ts`: the serialized-item parser (note, notebook, resource metadata) with unit tests.
- `src/oracles/jop-sync-network.ts`: airplane-mode, guest status probe, speed and Doze command builders and parsers, with unit tests.
- `src/oracles/jop-sync-logcat.ts`: sync terminal-state rule over logcat text, with unit tests.
- `src/oracles/jop-sync-verdicts.ts`: verdict wrapper (pass, expectedDefect, namedSkip, deferred) and the verdicts.json writer, with unit tests.
- `src/fixtures/jop-sync-proxy.ts`: a streaming fault proxy with 503 and 429 modes, with unit tests against a local upstream.
- `src/fixtures/jop-sync-titles.ts`: lane title helpers, with unit tests.
- `src/page-objects/joplin/jop-sync-notes.page.ts`: note creation (with the geolocation dismissal), drawer, sync trigger, idle wait, sync status screen.
- `tests/lane4-jop-offline-sync-conflicts/setup.spec.ts`: precondition spec (not a case).
- `scripts/ci/run-lane4-jop-offline-sync-conflicts.sh` and the `p3-jop-offline-sync-conflicts` job appended to `.github/workflows/pr.yml`.
- `docs/evidence/lane4-jop-offline-sync-conflicts.md`: probe evidence, decisions and per-case status.
- The three `lane0-spike.md` edits (Lane 1 to Lane 4 for G4), in their own commit.

## Probe rounds

Rounds 1 to 5 ran on the probe branch (runs listed in the evidence doc). Rounds 6 to 10 batch the remaining gates; the 10-run cap is the probe budget. Probe code never enters this PR.

## Not in this PR yet

Case specs are added only where a probe artifact has settled the behaviour. Any case the probe budget does not settle is recorded as DEFERRED in the evidence doc and in verdicts.json, with its evidence.
