# P3 Lane 0: foundation and live spike

Job id: `p3-foundation-spike`. Budget 40 minutes, step caps at most 30, margin at least 10.

## Scope

- Scaffold the suite: toolchain, strict TypeScript, ESLint, Prettier, pinned APK metadata and verification.
- Pin the target builds: Nextcloud Android 35.1.0 (generic flavour) and Joplin Android 3.7.12, verified by size and SHA-256.
- Pin the stack: Appium 3.9.1, appium-uiautomator2-driver 8.7.3, WebdriverIO 10.2.0 (with @wdio/cli and @wdio/appium-service at 10.2.0).
- Run the live spike on GitHub Actions emulators (KVM). The live gates come from artifacts of real runs, not from guesses.

## Gates

- G1 Connectivity over cleartext HTTP to `10.0.2.2:8080`, and the Nextcloud login path.
- G2 Joplin package name, launch activity and WebDAV target, from aapt2 and a live dump.
- G3 Selector map from real page-source dumps.
- G4 Joplin conflict UX on a live two-writer case.
- G5 Emulator primitives and manifest flags, recorded as available or namedSkip.
- G6 Default image versus google_apis, only if the default image shows a problem.

## Acceptance

- `npm run check` is green locally and in the `check` job.
- The `p3-foundation-spike` job is green once on a clean run, with its evidence in `docs/evidence/lane0-spike.md`.
- No APK, credential, probe code or probe output is committed.
