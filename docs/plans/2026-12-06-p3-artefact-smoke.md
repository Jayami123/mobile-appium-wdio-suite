# P3 Artefact smoke (P3-AF-SMOKE-001)

Plan note, written 6 Dec 2026 before any code. Branch `feat/2026-12-06-p3-artefact-smoke`, base `f6298fd` (PR #8).

## Scope

- One case: **P3-AF-SMOKE-001**, "Open a PDF fixture from the file list" (plan v2). Oracle: non-blank render by
  screenshot, clean logcat. Level: Basic.
- The other Artefact ids (P3-AF-SMOKE-002, FILE, KILL, STATE, RACE, MASVS, LOCK, NET, A11Y) stay open for a later lane.
  No id is invented or renumbered.
- Not in scope: any other app, the replacement chat-app lane, Element X code, the harness, any product fork, the
  Nextcloud and Joplin foundation smoke, PR #9.
- A case enters the README pass table only after two green CI runs of the same spec.

## Constants

| Item              | Value                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------- |
| Pins key and lane | `artefact`                                                                              |
| Suites            | `af` (smoke), `afd` (temporary discovery)                                               |
| Spec              | `tests/lane-artefact/artefact.smoke.spec.ts`                                            |
| Required screen   | The PDF viewer showing the fixture, confirmed by a stable marker from a real dump       |
| Backend           | none (no harness, no seed, no CA); `SCAN_PRODUCTS=none`                                 |
| Budget            | 1 uncounted badging run, 1 uncounted discovery run, at most 2 counted attempts          |
| Job caps (design) | Checkout 1, Node 1, Install 3, KVM 1, APK 5, Emulator 22, Scan 2, Upload 2 = 37; job 48 |

An attempt is a run where the emulator booted and the spec started. A run that died at `adb root` or before the app
launched is void.

## Decisions (defaults applied)

- D1: the owner's prompt extends the temporary-job exception in CLAUDE.md to the Artefact badging and discovery jobs.
  Recorded in its own commit; the owner reviews it at H1.
- D2: draft PR, opened after the first push, title lowercase, body says "do not merge" while temporary jobs exist.
- D3: the PDF reaches the app through the system file picker (the manifest says files come through pickers). Fallbacks,
  each tried once in discovery: VIEW intent with a readable content URI, the Quick Preview activity, `file://`.
- D4: non-blank oracle is a dependency-free PNG check over `node:zlib`; thresholds come from discovery screenshots.
- D5: `adb root` for debuggerd thread stacks, only in `onPrepare`, through a bounded-retry helper.
- D6: jobs live in `pr.yml` after `p3-ot-smoke`.
- D7: P3-AF-SMOKE-002 is not in this lane. Discovery records only whether an editor is reachable.
- D10: pin stays `v3.0.0-beta.11`.
- D11: package and launch activity come from `aapt2 dump badging` of the pinned APK in CI, never from source.
- D12: discovery code and the badging job are removed after the markers are frozen.

## Reuse (nothing copied)

`waitReady` (ready.ts), `settle` and the handler table (settle.ts, interrupts.ts), `SmokeRun` (smoke-run.ts),
`launchFresh` (device.ts), `readAppIdentity` (pins.ts), `captureFailure` (capture.ts), `captureThreadStacks`
(threads.ts), `errors.ts`, `ci-report.ts`, `Evidence`, `src/oracles/adb.ts`, `scripts/ci/run-wdio.sh`, and the
`p3-ot-smoke` job as the job template. Artefact-only code goes in `src/mobile/artefact/` and `src/fixtures/artefact-*`.

## Reading of the spike (Phase 0.4)

Source: spike run 47050922498, artifact `p3-probe-af-47050922498` (not expired on 5 Dec 2026). Read outside the repo.

- Badging in the spike lists five permissions and no `INTERNET`; native code `x86_64`. This is a hint only: the pins
  are written from the Phase 1 CI badging (D11).
- All five file intents ended on a screen with the text "This one won't open" and a "Close" button (dump
  `004-sp6-intent-sample-pdf.xml`), so A6 is confirmed: SP-7's "viewer" dump (`010-sp7-p1-viewer.xml`) is that
  refusal screen, not a viewer. SP-7's viewer and editor selector sets are not to be trusted.
- First launch shows a welcome screen with "WELCOME TO", "Skip" and "Continue" (dump `009-sp7-p1-home.xml`).

## Phases and holds

| Phase | What                                                                        | Ends with                                   |
| ----- | --------------------------------------------------------------------------- | ------------------------------------------- |
| 0     | Preflight, read, this note                                                  | commits                                     |
| 1     | Lane skeleton, shared-helper reuse, badging job, pins                       | check green, one push, draft PR, one CI run |
| 2     | One capped discovery run: overlays, file route, viewer marker, render stats | HOLD H1                                     |
| 3     | At most 2 counted CI attempts; owner runs 5 re-runs only on a flake         | HOLD H2 (flake only), verdict               |
| 4     | Evidence, README, PR body, final report                                     | final report                                |

Nothing from Phase 2 on starts until the owner says go after H1.

## Badging results (Phase 1, run 47557726406)

Read from the CI artifact `p3-af-badging-47557726406` (`identity.txt`, `badging.txt`, `apksigner.txt`), which matches the
spike's reading. All four jobs of that run were green.

- Package `com.chethan616.clearpdf`, launchable activity `com.chethan616.clearpdf.MainActivity`, version
  `3.0.0-beta.11` (versionCode 30000113), minSdk 29, targetSdk 37, native code `x86_64`. Written to `apps/pins.json`.
- `INTERNET`: **no** (resolves A4: the GitHub APK is the build without a network permission). Permissions: `RECORD_AUDIO`,
  `VIBRATE`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`, and the app's own
  `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`. No storage permission, as the manifest comment says.
- Signer: APK Signature Scheme v2 only, one signer, certificate DN `CN=ClearPDF Upload, O=ClearPDF, C=IN`, SHA-256
  `92fa506003c3e83b933cea5dec33cdae9d4f4beb27bcadf48a15fd0e487401e9`. Not a debug certificate. (The summary lines in
  `identity.txt` missed the signer digest because the script matched `Signer #1`; the raw `apksigner.txt` has it. The
  script is temporary and is removed with the discovery code.)

## Owner ruling at H1 (6 Dec 2026)

- Budget amendment: one extra uncounted discovery run, no third. Discovery runs used after it: 2 (the first is run
  47558585880, which did not tap `Open file`).
- The extra run takes, in order: (a) the system picker route, Home, `Create`, `Open file`, DocumentsUI, `/sdcard/Download`,
  the fixture by exact name; (b) Quick Preview with a `content://` data URI and the PDF mime type given to
  `resolve-activity`. The content-intent and `file://` results stand and are not repeated.
- If the viewer is reached: freeze the route, a viewer marker the refusal screen does not have, the non-blank
  threshold and the logcat patterns, then HOLD at H1 again. If no route reaches it: ESCALATE E6 with the dumps.
- The D1 commit `8579493` is approved; it changes only the Scope line and the one exception sentence.

## Owner ruling for Phase 3 (6 Dec 2026)

- Picker: wait for the DocumentsUI package to be the foreground package, not for page source; then tap the fixture by
  exact text. The fixture in Recent is the frozen route; if absent the spec fails with "fixture not in DocumentsUI
  Recent". No untested Downloads fallback (BACKLOG item added).
- Viewer marker: both `Page 1 of 1` and `artefact-smoke-fixture`; never assert the absence of home nodes.
- The permission deny handler is optional. The editor is out of scope. Threshold 0.005 accepted; the marker is the
  oracle. The logcat patterns are checked against noise only.
- Temporary badging and discovery jobs and code removed in this push (D12). Counted attempts: at most 2.

## Owner ruling at H2 (6 Dec 2026)

- TEST BUG accepted. Fix: the title is scoped to the viewer header (the title directly above `Page 1 of 1`, same left
  edge), checked by `viewerMarkerShown` over one page-source read; no strict single-element query for it.
- Sweep of the other strict queries in the artefact spec, fixed in the same commit if a home node could match.
- Budget amendment: one extra counted attempt, so at most 3 counted attempts (attempt 1 green, attempt 2 red, attempt 3
  is the push that carries this fix). If attempt 3 is green: hold for the owner's five re-runs on that run. If red: stop
  with the label and evidence; no more fixes without a ruling.

## D5 after PR #11 (6 Dec 2026)

`main` now has `enableAdbRoot` in `src/mobile/device.ts` (bounded retry, error text kept). The artefact lane's own
helper (`src/mobile/root.ts`) is deleted and `prepareDevice` calls `enableAdbRoot` for artefact; no second retry exists.

## Owner ruling after attempt 3 (6 Dec 2026)

- Push the `enableAdbRoot` switch with the evidence rows. That push is **attempt 4** (owner amendment).
- If attempt 4 is green: hold for the owner's five re-runs of that run. The pass claim counts only runs on the final head:
  attempt 4 plus the re-runs. Attempts 1 to 3 stay in the evidence as history. The README row flips from pending only
  after the re-runs, if they are 5 of 5 (void adb-root runs excluded, at most 7). If red: stop with label and evidence.
