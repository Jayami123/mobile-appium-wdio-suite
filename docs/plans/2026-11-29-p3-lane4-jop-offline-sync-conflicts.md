# P3 Lane 4: Joplin offline sync and conflicts (jop-offline-sync-conflicts)

Plan source: P3 master plan v2.0, Lane 4. CI job: `p3-jop-offline-sync-conflicts`. Branch: `feat/2026-11-29-p3-lane4-jop-offline-sync-conflicts`. Probe branch (never merged): `chore/2026-11-29-p3-lane4-live-probe`, PR #4.

## Scope

Nine cases, P3-JOP-SYNC-001 to P3-JOP-SYNC-009, on the Joplin Android app against the pinned harness Nextcloud (WebDAV sync root `/remote.php/dav/files/qa-owner/Joplin`). E2EE stays off (Lane 5). No harness, fork or APK change.

## What this PR contains

- `src/oracles/jop-sync-items.ts`: the serialized-item parser for notes, notebooks, resource metadata and revisions. Only notes are counted; revisions are parsed as their own kind.
- `src/oracles/jop-sync-network.ts`: airplane-mode, guest status, speed and Doze command builders and parsers.
- `src/oracles/jop-sync-logcat.ts`: the sync terminal-state rule over logcat text.
- `src/oracles/jop-sync-verdicts.ts` and `src/oracles/jop-sync-cases.ts`: one verdict per case (pass, fail or deferred), with probe evidence for every deferred case, and the fragment reader that fails closed.
- `src/fixtures/jop-sync-proxy.ts`: a fault proxy for 503 and 429.
- `src/fixtures/jop-sync-titles.ts`: lane title helpers.
- `src/page-objects/joplin/jop-sync-notes.page.ts`: note creation (with the geolocation prompt dismissed), drawer, sync trigger with an idle wait, and the sync status entry.
- Specs in `tests/lane4-jop-offline-sync-conflicts/`: `setup.spec.ts` (precondition, not a case), `doze.spec.ts` (SYNC-009); `cut-restore.deferred.ts` (SYNC-002) is kept but not run.
- `scripts/lane4-emit-verdicts.ts` and `scripts/ci/run-lane4-jop-offline-sync-conflicts.sh`, which run the specs one file at a time and write `verdicts.json`.
- The `p3-jop-offline-sync-conflicts` job in `.github/workflows/pr.yml`.
- The evidence document `docs/evidence/lane4-jop-offline-sync-conflicts.md`, with the probe ledger, decisions and verdict table.

## Verdicts

The verdict table is in the evidence document. SYNC-009 is PASS: its spec passed in CI runs 46676856963, 46680534971 and 46683580856. SYNC-002 is DEFERRED (no valid cut-proof in runs 3 to 6, cause unconfirmed). The other seven are DEFERRED, each with its probe evidence.

## Probe rounds

All ten probe runs are used. Their results are in the evidence document.
