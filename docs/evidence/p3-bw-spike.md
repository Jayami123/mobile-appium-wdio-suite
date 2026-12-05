# P3 Bitwarden spike: evidence

Bitwarden Android with Vaultwarden over https, replacing the dropped Element X lane. A spike: it answers feasibility gates G0 to G6 and claims no
plan-v2 case id. No secret appears in this file; the master password is never printed, logged or read back.

Pins: Bitwarden Android `2026.11.1` (tag `v2026.11.1-bwpm`, asset `com.x8bit.bitwarden-fdroid.apk`, 98233523 bytes), harness `v0.6.17` (Vaultwarden
`1.37.5`). Emulator: API 34, target default, x86_64, 4096M, 2 cores, screen 320x640.

## Runs

| Run         | Head    | Kind                                         | Verdict                                                          | Label                       | Root cause                                                                                                                                                                                                                                                         |
| ----------- | ------- | -------------------------------------------- | ---------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 47566326293 | 2a99fa4 | discovery (uncounted)                        | emulator booted, app launched, walk stopped at the region dialog | TEST BUG (discovery walker) | The walker looked for the "Self-hosted" option only while the landing screen was in the dump. With the dialog open the dump holds the dialog window alone (004-walk-03.xml), so no rule matched for 12 looks and the walk stopped. Not an ENVIRONMENT or CI cause. |
| 47567332833 | 9b6422c | discovery (uncounted, second, owner-allowed) | reached the master-password screen; the password was never typed | TEST BUG (discovery walker) | The walker looked for the password field by `password="true"`. The empty field `MasterPasswordEntry` reports `password="false"` in the dump (009-walk-08.xml), so no rule matched for 20 looks and the walk stopped. Not an ENVIRONMENT or CI cause.               |

Owner amendment (recorded): a second discovery run is allowed although the first died for a TEST BUG, not an ENVIRONMENT or CI cause. No third run. Counted-attempt and void budgets are unchanged.

Owner amendment (recorded): one final discovery run is allowed after the second run stopped on a walker TEST BUG. It is the last; if it stops short the spike closes as E6 with the dumps.

Budget: discovery 3 of 3 allowed (the third is the last, owner ruling; its run id is recorded when it finishes); counted attempts 0 of 2; void runs 0.

## G0 setup: pass so far

- APK: the fetch step fetched and verified size and SHA-256 against `apps/pins.json` (`apks: ... fetched and verified (98233523 bytes)`), installed unmodified
  (`run-wdio: install: Success`, `bitwarden/install.txt`).
- `aapt2 dump badging` (`bitwarden/badging.txt`, `bitwarden/identity.txt`): package `com.x8bit.bitwarden`, launchable activity
  `com.x8bit.bitwarden.MainActivity`, versionName `2026.11.1`, versionCode `22056`, targetSdkVersion `37`, native code includes `x86_64`.
  `apps/pins.json` now holds the package and activity read from that file. `am start -W` of that component printed `Status: ok`, `LaunchState: COLD`.
- CA: `bitwarden/ca-listing.txt` shows `7d6fca86.0` in `/data/misc/user/0/cacerts-added`, owner `system system`, mode `-rw-r--r--`, as root (`uid=0`).
  `actions.log` shows the CA written, and `adb root: ok on attempt 1 of 3`, before the `launch` step. The Appium session was created after the launcher's
  `onPrepare`, so the CA was in the user store before the session existed.
- Server: the harness step printed `Vaultwarden is up: https://127.0.0.1:8449`, and `ready vaultwarden health=ok`; `ready.mjs` and `up` use the harness CA
  over https. That the emulator reaches it is not shown yet: the walk did not get to a request.

## Screens observed, in order (run 47566326293, artifact `p3-bw-discovery-47566326293`, folder `bitwarden/run/`)

| Screen                                               | Dump                                                       | Markers (bare resource ids; the tag is on the clickable View)                                                                                                                                                 |
| ---------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Welcome carousel ("1 of 4", "Security, prioritized") | `002-walk-01.xml`                                          | `ChooseLoginButton`, `ChooseAccountCreationButton`                                                                                                                                                            |
| Landing "Log in to Bitwarden"                        | `003-walk-02.xml`                                          | `EmailAddressEntry` (EditText), `RegionSelectorDropdown` (shows "bitwarden.com"), `RememberMeSwitch`, `ContinueButton`, `CreateAccountLabel`                                                                  |
| Region dialog "Logging in on"                        | `004-walk-03.xml`                                          | `AlertPopup`, `AlertTitleText`, three `AlertRadioButtonOption` rows (bitwarden.com, bitwarden.eu, Self-hosted), `DismissAlertButton`                                                                          |
| Self-hosted environment (run 47567332833)            | `005-walk-04.xml`, typed: `006-walk-05.xml`                | `ServerUrlEntry` (EditText), `SaveButton`, `CloseButton`; other fields `WebVaultUrlEntry`, `IdentityUrlEntry`, `IconsUrlEntry`                                                                                |
| Landing after Save                                   | `007-walk-06.xml`, email typed: `008-walk-07.xml`          | `EmailAddressEntry`, region value text "Self-hosted", toast "The environment URLs have been saved."                                                                                                           |
| Master password                                      | `009-walk-08.xml` (and `010-walk-28-final.xml`, identical) | `MasterPasswordEntry` (EditText, `password="false"` while empty), `PasswordVisibilityToggle`, `LogInWithMasterPasswordButton`, `LogInWithSsoButton`, `LoggingInAsLabel` ("Logging in as <email> on 10.0.2.2") |

Overlays between launch and the master-password screen: none seen (no permission dialog, no coach mark, no device-verification or 2FA screen). The vault list was not
reached; its marker is not frozen, and the screens after the master-password screen are unobserved.

F2 (test tags as resource ids) is confirmed for this app: the three dumps show tags such as `ChooseLoginButton` and `EmailAddressEntry` as `resource-id`.
Taps and typing were done by coordinates from the dump (`mobile: clickGesture`) and `mobile: type`; `ChooseLoginButton` and `RegionSelectorDropdown` took
the tap (the screens changed in the next dump).

## G3 FLAG_SECURE screenshot behaviour (observation only)

Owner ruling: FLAG_SECURE is accepted as product behaviour. Blank screenshots are expected for this lane; the page source and logcat are the primary evidence. Nothing here
tries to bypass FLAG_SECURE, and screenshots are recorded (G3) but never relied on.

Screenshots are 320x640. Numbers come from `actions.log` (`g3 ...` lines); the PNGs are `g3-<look>-appium.png` and `g3-<look>-adb.png`.

| Screen                  | Method                      | Bytes | Distinct colours | Dominant share | Page source                | Verdict                                                                     |
| ----------------------- | --------------------------- | ----: | ---------------: | -------------: | -------------------------- | --------------------------------------------------------------------------- |
| Welcome (walk-01)       | Appium screenshot           |   703 |                1 |         1.0000 | 21267 characters, readable | blank                                                                       |
| Welcome (walk-01)       | `adb exec-out screencap -p` |  2195 |                1 |         1.0000 | same                       | blank                                                                       |
| Landing (walk-02)       | Appium screenshot           |   703 |                1 |         1.0000 | 26369 characters, readable | blank                                                                       |
| Landing (walk-02)       | `adb exec-out screencap -p` |  2195 |                1 |         1.0000 | same                       | blank                                                                       |
| Region dialog (walk-03) | Appium screenshot           |  2677 |              155 |         0.9963 | 13467 characters, readable | partly blank: the status bar is drawn (clock, icons), the app area is black |
| Region dialog (walk-03) | `adb exec-out screencap -p` |  4586 |              155 |         0.9963 | same                       | partly blank, same as above                                                 |

The vault list was not reached, so it has no row yet. Window flags (`g3-*-window-secure-lines.txt`, from `dumpsys window`): the app's windows show `SECURE` in their
`fl=` lines on the landing screen and the dialog (`fl=LAYOUT_IN_SCREEN SECURE LAYOUT_INSET_DECOR ...`, `fl=DIM_BEHIND SECURE ...`); the `secure=false` line is a
different field. Consequence for this lane: screenshots are not usable as evidence, so the page source and logcat are the primary captures. The page source stays
readable on every screen. P3-X-SEC-003 stays open; nothing is asserted.

## G4 credential scan: so far

The password was not typed in this run, so nothing could leak yet. `bitwarden/redaction-counts-before.txt`: 41 files read, 0 hold a seeded value. Redaction: 0 files
changed; scan: 41 files scanned, 0 hits (job log, run 47566326293). `export-masks.mjs` masked 2 values for `vaultwarden`. Canary: `src/mobile/bitwarden/plumbing.test.ts`,
"G4 redaction and the scan canary" (a fixture dump and a fixture Appium log that hold the password make the scan report it, and the redaction removes it).
The Appium log redaction count for a run that types the password is still to be measured.

## G1, G2, G4, G5, G6 (after the second discovery run)

| Gate                            | Status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1 seeded login                 | not reached. Run 47567332833 got through the welcome screen, the region dialog (Self-hosted), the server address (typed with `mobile: type`, saved), the email (typed, Continue) and stopped on the master-password screen (`009-walk-08.xml`). The password was not typed and the vault list was not reached.                                                                                                                                                                                                                                      |
| G2 CA trust, shown              | shown for the https route. `diagnostics/container-qa-harness-vaultwarden-vaultwarden-1.log` (run 47567332833) holds the requests the app made over https to `10.0.2.2:8449` with the user-store CA and no other client on the emulator: `20:48:38 GET /api/config => 200 OK` (right after Save) and `20:48:45 GET /api/devices/knowndevice => 200 OK` (right after Continue). Vaultwarden does not log the user agent (harness ADR 0011), so the log shows requests, not which client sent them. No login (`/identity/connect/token`) request yet.  |
| G4 no credential in an artifact | open. The password was never typed, so the Appium-log count for it is not measured. `redaction-counts-before.txt`: 66 files read, 0 hold a seeded value; redaction changed 0 files; scan: 66 files scanned, 0 hits (job log). The Appium log does hold every `mobile: type` payload in clear (the server address and the email appear in `appium-server.log` lines 314 and 412), so the password will appear there too when it is typed; the redaction is the line that removes it, and the canary test shows it does. Not yet shown on a real run. |
| G5 adb root                     | Phase A merged (PR #11). `adb root: ok on attempt 1 of 3` in both runs.                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| G6 stability                    | not started (the owner's 5 re-runs, after Phase 3)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
