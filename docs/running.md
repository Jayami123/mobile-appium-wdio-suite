# Running the suite

CI is the primary path. The emulator needs KVM, which the GitHub Actions `ubuntu-latest` runner provides.

## CI (primary)

- `check` job: install, `npm run check`.
- `p3-ot-smoke` job: pinned OpenTodo APK, harness OpenTodo server up, emulator smoke, scan, upload. Artifacts are under
  `artifacts/opentodo/`.
- `p3-af-smoke` job: pinned Artefact APK, no backend, emulator smoke, scan, upload. Artifacts are under
  `artifacts/artefact/`. It opens a generated PDF through the system picker and checks the viewer.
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
