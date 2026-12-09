# Running the suite

CI is the primary path. The emulator needs KVM, which the GitHub Actions `ubuntu-latest` runner provides.

## CI (primary)

- `check` job: install, `npm run check`.
- `p3-ot-smoke` job: pinned OpenTodo APK, harness OpenTodo server up, emulator smoke, scan, upload. Artifacts are under
  `artifacts/opentodo/`.
- `p3-af-smoke` job: pinned Artefact APK, no backend, emulator smoke, scan, upload. Artifacts are under
  `artifacts/artefact/`. It opens a generated PDF through the system picker and checks the viewer.
- `p3-af-l1-file` job (a matrix of seven suites) and `p3-af-l1-edit` job (a matrix of four suites): the Artefact lane 1 cases
  (`P3-AF-FILE-001`, `P3-AF-FILE-002`, then `P3-AF-SMOKE-002`, `P3-AF-STATE-001` and `-002`, `P3-AF-RACE-001`, `P3-AF-KILL-001` and
  `-002`). Pinned Artefact APK, no backend, `P3_LANE: artefact`, `scripts/ci/run-wdio.sh <suite> artefact`. Artifacts are
  `p3-af-l1-<suite>-<run id>`. Suites: `af-l1-file-pdf`, `-docx`, `-xlsx`, `-pptx`, `-routes-a`, `-routes-b`, `-big`, `af-l1-state`,
  `af-l1-race`, `af-l1-kill`, `af-l1-smoke`. A test wrapped in `expectDefect` (a known-bug test) passes while its bug exists.
- `p3-af-l2-sec` job (a matrix of three suites) and `p3-af-l2-ui` job (a matrix of three suites): the Artefact lane 2 cases (`P3-AF-MASVS-001`, `-002`, `P3-AF-LOCK-001` as a `namedSkip`, `P3-AF-NET-001`,
  `P3-AF-RACE-002`, `P3-AF-A11Y-001`, `-002`). Same shape as the lane 1 jobs. Suites: `af-l2-masvs1`, `af-l2-masvs2`, `af-l2-net`, `af-l2-race`, `af-l2-a11y-names`, `af-l2-a11y-targets`.
- `p3-af-l3-pdfact`, `p3-af-l3-leak` and `p3-af-l3-backup` jobs (one suite each): the Artefact lane 3 cases `P3-AF-PDFACT-001` (`af-l3-pdfact`), `P3-AF-LEAK-001` (`af-l3-leak`) and `P3-AF-BACKUP-001`, whose dynamic part is `af-l3-backup` (the static manifest rule is a unit test that `check` runs). Same shape as the lane 1 and 2 jobs, with `P3_LANE: artefact` and `scripts/ci/run-wdio.sh <suite> artefact`. The backup job first builds the control package from this repo's own fixture source (`scripts/ci/build-fixture.sh`, never committed as an APK) and turns `bmgr` on only for the case, restoring it afterwards. Artifacts are `p3-af-l3-<case>-<run id>`. Evidence: `docs/evidence/p3-af-lane3.md`.
- Artefact lane 4 jobs (one suite each, same shape): `p3-af-l4-leak002` (`af-l4-leak002`), `p3-af-l4-intent` (`af-l4-intent`), `p3-af-l4-office` (`af-l4-office`: `P3-AF-XXE-001` and `P3-AF-ZIP-001`), `p3-af-l4-pdfjs-pre` (`af-l4-pdfjs-pre`, the positive control and (b), (d), (e)), `p3-af-l4-pdfjs-a` and `p3-af-l4-pdfjs-c` (one bomb each, both `needs` the pre job, `if: always()`), and `p3-af-l4-redos-outline`, `p3-af-l4-redos-title`, `p3-af-l4-redos-control` (`af-l4-redos-*`). The bombs that can kill the emulator run in their own jobs so that one cannot hide the others. Artifacts are `p3-af-l4-<job>-<run id>`. Evidence: `docs/evidence/p3-af-lane4.md`.
- Local runs of the lane 1 and 2 suites are not documented in this file, so none is added for lane 3: the CI command above is the only verified form.
- Element X has no CI job: it is blocked by PRODUCT BUG P3-EX-BUG-001
  ([finding](findings/P3-EX-BUG-001-element-x-main-thread-hang-after-login.md)). Its spec and helpers stay in the repo.
- `p3-foundation-spike` job: pinned APKs, harness Nextcloud up, emulator smoke, scan, upload. The artifacts are under
  `artifacts/lane0/`.

## Local (optional, needs Android Studio)

The emulator path on a laptop is optional. It needs Android Studio with an x86_64 API 34 image and KVM (or the Windows
hypervisor). There is no verified local command output in this repo yet; add it only after a local run is observed.

## Commands

- `npm ci --ignore-scripts=false`: install. The harness builds its `dist` in its prepare step, so scripts must run.
- `npm run check`: typecheck, lint, format check, unit tests, build.
- `npm run harness:up:synapse` / `harness:down:synapse` and `harness:up:opentodo` / `harness:down:opentodo`: start and
  stop the smoke backends. `harness:up` / `harness:down` do the same for the foundation smoke's Nextcloud. Never use
  `docker compose` by hand.
- `npm run smoke:elementx`, `npm run smoke:opentodo` and `npm run smoke:artefact`: run one smoke with the WebdriverIO
  test runner (it starts Appium). They need a booted emulator and the installed APK; the first two also need their
  harness backend.
- `npm run apks:fetch`: download and verify the pinned APKs into `.cache/apks/`.
- `npm run scan:artifacts -- artifacts`: fail-closed scan for credential values before any upload.

## Secrets

The owner and database passwords stay in the harness state file. They are read in-process and masked in CI. Never print
or upload them.

## OpenTodo lane 1

Four jobs: `p3-ot-l1-core`, `p3-ot-l1-sess`, `p3-ot-l1-account`, `p3-ot-l1-member`. Each runs `scripts/ci/ot-root.sh <suite> opentodo`,
which turns on adb root (a failed root is a void attempt, exit 3) and starts Appium and WebdriverIO. The jobs set
`OPENTODO_PUBLIC_URL=http://10.0.2.2:18082`; the app talks to the fault proxy the spec starts on 127.0.0.1:18082.
Parked cases live in `tests/lane-opentodo/lane1/partial/` and run in no suite. Evidence: `docs/evidence/p3-ot-lane1.md`.

## OpenTodo lane 2

Three jobs: `p3-ot-l2-masvs`, `p3-ot-l2-net`, `p3-ot-l2-ui`, run like lane 1 through `scripts/ci/ot-root.sh <suite> opentodo`. The parked
P3-OT-MASVS-002 is in `tests/lane-opentodo/lane2/partial/` and runs in no suite. `P3-OT-BUG-2` runs under `expectDefect`
(`src/mobile/opentodo/expected-defect.ts`): the case stays green while the defect shows and fails with `NO LONGER FAILS` once it is fixed.
Evidence: `docs/evidence/p3-ot-lane2.md`.

## Bitwarden lane 1

Four jobs: `p3-bw-smoke` (suite `bw`, `P3-BW-SMOKE-001`), `p3-bw-l1-lock`, `p3-bw-l1-server`, `p3-bw-l1-rate` (suites `bw-l1-lock`,
`bw-l1-server`, `bw-l1-rate`). Each starts the harness Vaultwarden (`npm run harness:up:vaultwarden`), runs
`bash scripts/ci/run-wdio.sh <suite> bitwarden` in the emulator step (the new suites set `P3_LANE: bitwarden`, because
`src/mobile/lane.ts` only knows `bw`), then redacts and scans the artifacts before upload. The app is FLAG_SECURE, so its
screenshots are blank: the page source, the Vaultwarden log and the REST oracle are the evidence. Runner logins share the
per-IP login limit with the app (burst 10, then one per 60 s). Evidence: `docs/evidence/p3-bw-lane1.md`; plan:
`docs/plans/2026-12-06-p3-bw-lane1.md`.

## OpenTodo lane 3

Case jobs (permanent): `p3-ot-l3-intent001` (INTENT-001), `p3-ot-l3-backup001` (BACKUP-001), `p3-ot-l3-leak001` (LEAK-001, red as designed), `p3-ot-l3-sync002` (SYNC-002), `p3-ot-l3-sync003` (SYNC-003). Each runs through `scripts/ci/ot-root.sh <suite> opentodo`, with the harness up (OpenTodo through the fault proxy address where the case needs it). The intent and backup jobs build the fixture control and sender (`scripts/ci/build-fixture.sh .cache/fixture-apks com.p3probe.control`).

The OpenTodo lane 3 discovery jobs were removed from the PR when the lane closed out. Their results are in `docs/evidence/p3-ot-lane3.md`, and the open items with their done-when conditions are in `docs/BACKLOG.md` (OpenTodo lane 3).

Positive control of INTENT-001 (correct token) is a documented `namedSkip`: it needs the registration token, which is not read.

## Bitwarden lane 2

Three jobs: `p3-bw-l2-masvs` (MASVS-001/002/003, suite `bw-l2-masvs`), `p3-bw-l2-screen` (MASVS-004/005 and A11Y-001, suite `bw-l2-screen`), `p3-bw-l2-net` (NET-001, suite `bw-l2-net`); each sets `P3_LANE: bitwarden`. The manifest cases read the pinned APK with `aapt2 dump xmltree` on the runner; the device cases use adb root (`dumpsys`, the data scan, `am start` with hostile intents, `cmd connectivity airplane-mode`) and Appium's `mobile: getClipboard`. Evidence: `docs/evidence/p3-bw-lane2.md`; plan: `docs/plans/2026-12-06-p3-bw-lane2.md`.

## Bitwarden lane 3

Permanent case jobs (suite named in brackets, each with `P3_LANE: bitwarden` and `scripts/ci/run-wdio.sh <suite> bitwarden`):
`p3-bw-l3-sync-001` (`bw-l3-sync-001`), `p3-bw-l3-sync-002` (`bw-l3-sync-002`), `p3-bw-l3-leak-001` (`bw-l3-leak-001`),
`p3-bw-l3-leak-002` (`bw-l3-leak-002`), `p3-bw-l3-intent-001` (`bw-l3-intent-001`), `p3-bw-l3-intent-002` (`bw-l3-intent-002`),
`p3-bw-l3-autofill` (`bw-l3-autofill`, two spec files) and `p3-bw-l3-backup` (`bw-l3-backup`). The fixture APKs are built by
`scripts/ci/build-fixture.sh` (four packages, or the control only for the backup job), and the job records the build's dex check
and the sender's preflight evidence in its artifacts. Every job starts the Vaultwarden harness with `npm run harness:up:vaultwarden`
and stops it with a guard, as the other Bitwarden jobs do. Artifacts are `p3-bw-l3-<job>-<run id>`. Evidence:
`docs/evidence/p3-bw-lane3.md`; plan: `docs/plans/2026-12-07-p3-bw-lane3.md`.

Known-bug rows (`expectDefect`) fail with their labelled assertion; a pass there reports the defect gone (`DefectGone`), so the
marker is removed on purpose. The marker rows of this lane are `P3-BW-BUG-001` (autofill claim), `P3-BW-BUG-002` (masked
editable fields) and `P3-BW-BUG-003` (extra token requests). The clipboard kill row of `P3-BW-LEAK-002` is an observation
candidate and has no marker until a second valid observation.
