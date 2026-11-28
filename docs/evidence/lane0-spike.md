# Lane 0 spike evidence

Status of this document: written from the live probe artifacts of PR B (`chore/2026-11-28-p3-lane0-live-probe`, draft,
never merged). Only observed text is recorded here. No credential values, no unredacted logcat.

## Outcome by gate

| Gate                             | Verdict                                                                                                                        | Evidence (run ID, artifact)                                                                                                                                                  |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1 connectivity and HTTP vs TLS  | PASS for Nextcloud (cleartext `http://10.0.2.2:8080` works from the app and the emulator); Joplin cleartext sync PASS (see G2) | run 46177496994 `g1-status-from-emulator.txt` (HTTP/1.1 200); run 46179904990 `nc-4-after-grant.png` ("Account connected")                                                   |
| G1 Nextcloud login path          | Login Flow v2 in the app's WebView (browser login), not a native form                                                          | run 46178664386 `nc-3-loginform.png`; run 46179904990 `nc-4-after-grant`                                                                                                     |
| G2 Joplin identity               | PASS: package `net.cozic.joplin`, launch `net.cozic.joplin.MainActivity`                                                       | run 46176424517 `joplin-v3.7.12.badging.txt`                                                                                                                                 |
| G2 Joplin WebDAV path            | PASS: `/remote.php/dav/files/qa-owner/Joplin`                                                                                  | run 46184982762 (round 11): `g2/mkcol.txt` 201, `round11/logcat-joplin-sync.txt` (`Sync: finished`, `createRemote: 9`), `round11/propfind-1.xml` lists `info.json` at poll 1 |
| G3 selector map                  | Partial: Nextcloud first-run ids are stable; WebView and Joplin settings need text or coordinates                              | see "Selector reliability"                                                                                                                                                   |
| G4 Joplin conflict UX            | OPEN, deferred to Lane 1                                                                                                       | run 46185675472 (round 12), see "G4 OPEN"                                                                                                                                    |
| G5 primitives and manifest flags | Partial, observed only                                                                                                         | run 46181035155 `g5-*.txt`; see "Primitives"                                                                                                                                 |
| G6 default vs google_apis        | Not needed: no launch or flow crash on the default image                                                                       | runs 46176424517 onward; no FATAL EXCEPTION in app processes                                                                                                                 |

## G2: Joplin WebDAV path (PASS)

- Sync target: `http://10.0.2.2:8080/remote.php/dav/files/qa-owner/Joplin` (set in Joplin's settings, username `qa-owner`).
- Root pre-created with `MKCOL`: HTTP 201 (run 46182920019, run 46184982762). Whether Joplin needs the root to exist is
  not tested in isolation; the precondition is kept as harmless.
- Failed attempts before the pass, with their causes:
  - Run 46181035155 (round 8): the Synchronize tap missed; no sync ran.
  - Run 46182920019 (round 9): the username field read `qa-ownert` (an extra character), and the Synchronize tap landed
    on a note because the drawer was closed.
  - Run 46183976512 (round 10): the username was exact and the sync ran, but failed with
    `Sabre\DAV\Exception\NotAuthenticated` on `GET .../Joplin/info.json` (logcat). The keyboard covered the password
    field, so the saved password was empty.
  - Run 46184982762 (round 11): the keyboard was closed before the password tap. G2 passed.
- Joplin does not expose the drawer state in the UI hierarchy: drawer items keep their bounds when the drawer is closed.
  The drawer is confirmed open only when the first note moves from x=16 to x=266 (round 4 dumps).

## G4: Joplin conflict UX (OPEN, deferred to Lane 1)

- Run 46185675472 (round 12, last allowed probe run). The server-side change was accepted: `PUT` on the Welcome note
  `1. Welcome to Joplin!` returned HTTP 204, and the server title became `1. Welcome to Joplin (remote edit)`.
- The in-app tap on the note's title in the list did not open the note editor. The screen that followed was an Android
  share chooser (`Gallery`, `Phone`, `Messaging`, `WebView Browser Tester`, `Camera`), not Joplin.
- Cause of the share chooser: the tap at the list position landed on a link or an attachment-like element of the Welcome
  note content, which Joplin hands to Android. This is a hypothesis from the chooser contents; the note body was not
  inspected. The second sync never ran, so no conflict was observed.
- Probe budget: 12 of 12 runs used. No conflict copy, no `Conflicts` notebook observed.
- Lane 1 must open the note through an element with a stable id (or the edit action), confirm the editor is shown before
  typing, and then assert the conflict presentation.

## Lane 0 smoke (CI, p3-foundation-spike job)

Green run: `46192712534` (head `8275a5c`), job `p3-foundation-spike` success in 4 min 12 s. Artifact:
`p3-foundation-spike-46192712534` (`lane0/run.log`, `lane0/smoke.log`, `lane0/smoke/`, `lane0/timings.json`).

| Test                                                                                  | Result                           | Timing (ms) |
| ------------------------------------------------------------------------------------- | -------------------------------- | ----------- |
| 1. Nextcloud reachable; WebDAV round trip (64 KiB) matches SHA-256; one filecache row | ok                               | 1551        |
| 2. Nextcloud Login Flow v2 over cleartext `http://10.0.2.2:8080`                      | ok (ends at "Account connected") | 29983       |
| 3. Joplin launches; WebDAV sync target saved (URL and username verified on screen)    | ok                               | 24645       |
| 4. Logcat contains no test credential variable (scan, names only)                     | ok                               | n/a         |
| 5. Teardown: folder gone (PROPFIND 404), no filecache row                             | ok                               | 993         |

Harness: the `check` job on the same head was fixed in a follow-up commit (`adb.test.ts` void registrations); see the
final PR head for its run.

### How the Nextcloud password entry was found (honest history)

The Login Flow v2 password field accepted nothing in five consecutive CI runs, while the account field accepted input on
the same path. Each attempt is recorded with its artifact so the cause can be audited:

| Run         | Attempt                                                                                          | Result                                                               |
| ----------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| 46188983798 | one `input text` of the 32-character password after a tap                                        | field empty; no grant page                                           |
| 46189711803 | the password in 8-character chunks, 500 ms apart                                                 | field empty                                                          |
| 46190463123 | diagnostic: `abcdefgh` typed after a tap; screenshot `nc-diag-abc`                               | field empty, so the characters, not the password, were not the cause |
| 46191151855 | diagnostic: `KEYCODE_*` key events after a tap; screenshot `nc-diag-keys`                        | field empty                                                          |
| 46192118462 | the same, after confirming the active input method was `com.android.inputmethod.latin/.LatinIME` | field empty; the input method was not the cause                      |
| 46192712534 | focus moved from the account field with TAB (`KEYCODE_TAB`), then key events                     | **passed**; grant page reached; "Account connected"                  |

The working route moves focus with TAB. The tap on the password field, which round 5 used, did not move input focus in these
runs. The cause of the tap failure is not established; the TAB route is the one that passed.

### Joplin cold start

The first Joplin screen was captured blank (run 46188983798). The smoke now polls for the main list for up to 90 s.

### Driver

`appium driver install` for `appium-uiautomator2-driver@8.7.3` reported "already installed" in the passing run; the script now
checks `appium driver list --installed` first. Appium 3.9.1 status is `up` before the session starts.

## Pins verified (apps/pins.json)

- Nextcloud Android 35.1.0, generic flavour: 108451756 bytes, SHA-256 `17a458c0…206affe`, equals GitHub digest.
- Joplin Android 3.7.12: 177188735 bytes, SHA-256 `f5cf596d…ced79`, equals GitHub digest.
- Package names and launch activities come from `aapt2 dump badging` in run 46176424517.
- Emulator: API 34, x86_64, target default (device sdk 34, abi x86_64 in run 46176424517). The exact system-image string
  was not recorded in the probe; the smoke job records it from the runner's sdkmanager output.
- Harness: `v0.6.14` resolves to `a98504f671021d3b77c38cd901b12ac307d71cc4`.

## Primitives (G5, observed in run 46181035155 unless noted)

| Primitive                            | Result                                                                                              |
| ------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `adb shell am start -W`              | Used in round 1 (run 46176424517): Joplin cold launch TotalTime 500 ms; Nextcloud TotalTime 1575 ms |
| `dumpsys gfxinfo <pkg>`              | Returns output for both packages                                                                    |
| `dumpsys meminfo <pkg>`              | Returns output for both packages                                                                    |
| `adb emu gsm call`                   | Returned OK                                                                                         |
| `dumpsys deviceidle force-idle`      | "Unable to go deep idle; not enabled" (not usable as-is)                                            |
| `screencap`                          | Works; screens of both apps rendered, so neither was FLAG_SECURE in the screens captured            |
| `allowBackup` (manifest)             | Joplin: `false` (run 46176424517 manifest-flags)                                                    |
| Finger touch, low-storage simulation | Not tested                                                                                          |

## Selector reliability (G3)

- Nextcloud first-run: resource ids `com.nextcloud.client:id/login`, `host_own_server`, `signup` are present and stable in
  the round 1 and round 3 dumps. Preferred.
- Nextcloud server address field: no id; the first `android.widget.EditText` on the screen was used. Weak.
- Nextcloud Login Flow v2 WebView (Log in button, form fields, Grant access): not in the UI hierarchy except for text
  labels. Used screenshot coordinates (160,626), (160,313), (160,362), (160,455), (160,477). **Known selector weakness:
  coordinates depend on the emulator screen size (320x640 dp in these runs) and the WebView layout.**
- Joplin drawer toggle: no id; top-left node coordinate (26,50). Weak.
- Joplin drawer and settings: text labels only (`Configuration`, `Synchronization`, `(None)`, `WebDAV`,
  `CHECK SYNCHRONIZATION CONFIGURATION`). They depend on the device language (English in these runs). Weak.
- Joplin WebDAV fields: `android.widget.EditText` instances 0 to 2 (URL, username, password). The dump does not show the
  password value; the smoke verifies the URL and username only.

## Timings (from job timestamps)

- Harness up: about 67 s (run 46176424517, step start to end).
- Emulator round 11 step: about 3 min (run 46184982762, 20:12:02 to 20:15:11 UTC).
- Install of `npm ci` on the runner: about 22 s (run 46178029542, 727 packages).
- Each probe round's job: about 10 to 20 min wall time, dominated by the emulator boot.

## CI budgets (margin rule: timeout minus the sum of step caps is at least 10 minutes)

- `check` job: timeout 15 min, step caps 1 + 1 + 2 + 1 = 5 min, margin 10 min.
- `p3-foundation-spike` job: timeout 40 min, step caps 1 + 1 + 3 + 1 + 3 + 5 + 1 + 1 + 10 + 2 + 1 + 1 = 30 min,
  margin 10 min.

## Lockfile warning and the harness dist (npm ci on the runner)

- Toolchain: Node 22.23.5 (`node -v`). The npm that ships with it is **10.9.9** (`npm -v` run from the Node 22.23.5
  binary, SHA-256 verified against nodejs.org). CI setup-node uses the same build, so CI runs npm 10.9.9.
- Regenerating `package-lock.json` with that npm, both for the host platform and with `--os=linux --cpu=x64`, produced a
  file byte-identical to the committed one. The lockfile is consistent; it is not stale.
- Warning source, from the verbose log of run 46187599995 (check job): `npm warn reify invalid or damaged lockfile
detected` is printed during reify, followed by `npm verbose reify failed optional dependency` for 49
  platform-specific optional packages (win32, darwin, sunos, freebsd and musl variants of `@img/sharp-*` and
  `@esbuild/*`, plus `fsevents`). The harness git entry is not in those lines: its codeload fetch appears later in the
  log. The working hypothesis is the optional platform entries, not the harness. Not fixed; it does not block Lane 0.
- Harness dist: in run 46187599995 the harness `prepare` step did not run during `npm ci` (no prepare line in the log,
  and lint could not resolve `qa-portfolio-harness` types). `scripts/ci/ensure-harness-dist.sh` now checks for
  `dist/index.js` after every `npm ci` and runs `npm rebuild qa-portfolio-harness` if it is missing. Root cause not yet
  proven. Earlier probe runs had a working harness:up, so the difference is not established.

## Known weaknesses and deviations

- Appium is started by `scripts/ci/run-smoke.sh`, not by a WebdriverIO test-runner framework. The spec uses node:test and
  webdriverio's `remote()` to keep the dependency set to the pinned stack.
- Postgres oracle uses the harness's `createPgClient`, read-only, against `oc_filecache`.
- The Nextcloud login is the real Login Flow v2 flow. Its coordinate steps need the 320x640 emulator screen.
- The local `npm run check` cannot resolve the harness package types (the local `node_modules` copy has no `dist`). CI's
  `npm ci` builds `dist` in the harness prepare step, so the typecheck and the smoke resolve there.
