# Running the suite

CI is the primary path. The emulator needs KVM, which the GitHub Actions `ubuntu-latest` runner provides.

## CI (primary)

- `check` job: install, `npm run check`.
- `p3-foundation-spike` job: pinned APKs, harness Nextcloud up, emulator smoke, scan, upload. The artifacts are under
  `artifacts/lane0/`.

## Local (optional, needs Android Studio)

The emulator path on a laptop is optional. It needs Android Studio with an x86_64 API 34 image and KVM (or the Windows
hypervisor). There is no verified local command output in this repo yet; add it only after a local run is observed.

## Commands

- `npm ci --ignore-scripts=false`: install. The harness builds its `dist` in its prepare step, so scripts must run.
- `npm run check`: typecheck, lint, format check, unit tests, build.
- `npm run harness:up` and `npm run harness:down`: start and stop the harness Nextcloud. Never use `docker compose` by hand.
- `npm run apks:fetch`: download and verify the pinned APKs into `.cache/apks/`.
- `npm run scan:artifacts -- artifacts`: fail-closed scan for credential values before any upload.

## Secrets

The owner and database passwords stay in the harness state file. They are read in-process and masked in CI. Never print
or upload them.
