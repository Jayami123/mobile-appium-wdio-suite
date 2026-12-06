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
