# CLAUDE.md — mobile-appium-wdio-suite (P3)

Rules for working in this repo. Written for the maintainer's workflow; the maintainer merges.

## Scope

- P3 mobile suite: Element X Android, OpenTodo Android, Artefact and Bitwarden Android, Appium 3 + UiAutomator2 + WebdriverIO 10, on the Android emulator.
- Backend: `qa-portfolio-harness` at tag `v0.6.17` (`github:Jayami123/qa-portfolio-harness#v0.6.17`). Synapse (HTTPS front on host port 8448 with the harness CA), OpenTodo (`10.0.2.2:8082` from the emulator) and Vaultwarden (`https://10.0.2.2:8449` from the emulator, `127.0.0.1:8449` on the runner, with the same harness CA as Synapse). Never Outline, Penpot, Mattermost, LibreChat, OpenClaw, LiteLLM or Twenty.
- The earlier Nextcloud and Joplin foundation smoke stays as it is, with its own Nextcloud backend. No new work on it.
- `P4_MAIL` and `P4_SECOND_IDENTITY` stay unset.

## Hard rules

- Never edit `qa-portfolio-harness`, an app under test, or a product fork (including `Jayami123/nextcloud-android` and `Jayami123/joplin`). They are read-only references.
- Never repackage, re-sign or patch an APK. Test the official unmodified release APKs.
- APKs are never committed. They are fetched by `npm run apks:fetch` and checked against `apps/pins.json` (size and SHA-256).
- A test fixture app built in CI from this repo's own source (`fixture-app/`; never committed as an APK, never a product APK, never a repackaged or re-signed product APK) is allowed for caller, intent, provider and backup-control fixtures. The maintainer approved this.
- Start and stop backends only through the harness scripts: `npm run harness:up:synapse` / `harness:down:synapse`, `npm run harness:up:opentodo` / `harness:down:opentodo`, `npm run harness:up:vaultwarden` / `harness:down:vaultwarden`, and `harness:up` / `harness:down` for the foundation smoke's Nextcloud. Never run `docker compose` by hand.
- Selectors, Page Objects and specs come only from artifacts of real emulator runs. No guessed selector, package name, activity or URL scheme.
- Probe-only specs and scripts never land on the Lane 0 PR. Probe code lives only on the never-merged probe branch. One exception: during Phase 2 of the Element X and OpenTodo rebuild, for the Artefact badging and discovery jobs, and for the OpenTodo lane discovery jobs, a temporary discovery job and its specs may sit on that PR. They must be removed before the PR is marked ready.
- The Bitwarden lane may carry a temporary discovery job on its case PRs; it is removed before the PR is marked ready.
- Bitwarden sets FLAG_SECURE: its screenshots are blank by product design. Page source, `dumpsys window` and logcat are the evidence; never try to bypass it.
- No blind retries, no silent skips. `expectedDefect()` only for a proven product bug with evidence; `namedSkip()` only for a documented environment gap.
- Never print, log, commit or upload a password, app password or token. Mask values with `::add-mask::` before first use. Print variable names, never values.
- Workflows trigger on `pull_request` and `push` to `main` only. No `workflow_dispatch`, no schedule. Pin third-party actions by full commit SHA with the version in a trailing comment.
- CI budget: for every job, `timeout-minutes` minus the sum of step `timeout-minutes` caps must be at least 10. Give every step a cap. Split a job rather than raising a timeout.

## Git and PR hygiene

- Branch names are dated: `feat/…`, `chore/…`, `docs/…`. Conventional Commits with lowercase subjects. Small logical commits.
- Stage by explicit path (`git add <path>`), never `-A` or `.`. No force-push, no amend or rebase after a push.
- No commit trailers (`Co-Authored-By`, `Signed-off-by`, session links).
- PR titles are lowercase Conventional Commits. PR bodies carry no session links and no tool footer.
- In repo text and commits, write "the maintainer", not a personal name. Leave `LICENSE` and the existing `README.md` header unchanged.

## Toolchain pins

- Node 22.23.5 (`.nvmrc`, CI `setup-node`). Engines: `>=22.23.4 <23 || >=24.22.1 <25`.
- `appium@3.9.1`, `appium-uiautomator2-driver@8.7.3`, `webdriverio@10.2.0`, `@wdio/cli@10.2.0`, `@wdio/appium-service@10.2.0`, `@wdio/globals@10.2.0`, `@wdio/local-runner@10.2.0`, `@wdio/mocha-framework@10.2.0`, `@wdio/spec-reporter@10.2.0`. Do not use driver 9 or 10 (they need Appium 4).

## Checks

- `npm run check` = typecheck + lint + format check + unit tests + build. It must be green before a PR goes up.
