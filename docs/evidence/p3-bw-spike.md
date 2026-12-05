# P3 Bitwarden spike: evidence

Bitwarden Android with Vaultwarden over https, replacing the dropped Element X lane. A spike: it answers feasibility gates G0 to G6 and claims no
plan-v2 case id. No secret appears in this file; the master password is never printed, logged or read back.

Pins: Bitwarden Android `2026.11.1` (tag `v2026.11.1-bwpm`, asset `com.x8bit.bitwarden-fdroid.apk`, 98233523 bytes), harness `v0.6.17` (Vaultwarden
`1.37.5`). Emulator: API 34, target default, x86_64, 4096M, 2 cores, screen 320x640.

## Runs

| Run         | Head    | Kind                                                 | Verdict                                                             | Label                       | Root cause                                                                                                                                                                                                                                                                                                                            |
| ----------- | ------- | ---------------------------------------------------- | ------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 47566326293 | 2a99fa4 | discovery (uncounted)                                | emulator booted, app launched, walk stopped at the region dialog    | TEST BUG (discovery walker) | The walker looked for the "Self-hosted" option only while the landing screen was in the dump. With the dialog open the dump holds the dialog window alone (004-walk-03.xml), so no rule matched for 12 looks and the walk stopped. Not an ENVIRONMENT or CI cause.                                                                    |
| 47567332833 | 9b6422c | discovery (uncounted, second, owner-allowed)         | reached the master-password screen; the password was never typed    | TEST BUG (discovery walker) | The walker looked for the password field by `password="true"`. The empty field `MasterPasswordEntry` reports `password="false"` in the dump (009-walk-08.xml), so no rule matched for 20 looks and the walk stopped. Not an ENVIRONMENT or CI cause.                                                                                  |
| 47568927097 | 5bfd3b3 | discovery (uncounted, third and last, owner-allowed) | reached the vault list: login accepted, empty vault shown           | none                        | Walker fixes: password field by `MasterPasswordEntry`; no tap after the log-in tap.                                                                                                                                                                                                                                                   |
| 47569592433 | 04b5306 | not a run                                            | cancelled during the APK fetch, before any emulator or harness step | CI (my push order)          | A first push held the evidence commit while the discovery job was still in the workflow; the job was cancelled at the fetch step (no emulator, no Vaultwarden, no walk), then the removal commit followed. Its redact-and-scan step failed on the missing artifacts folder and the upload was skipped, so the fail-closed order held. |
| 47571220534 | 655a388 | counted attempt 1                                    | green: login reached the empty vault, server granted the token      | none                        | none                                                                                                                                                                                                                                                                                                                                  |

Owner amendment (recorded): a second discovery run is allowed although the first died for a TEST BUG, not an ENVIRONMENT or CI cause. No third run. Counted-attempt and void budgets are unchanged.

Owner amendment (recorded): one final discovery run is allowed after the second run stopped on a walker TEST BUG. It is the last; if it stops short the spike closes as E6 with the dumps.

Budget: discovery 3 of 3 used (the third was the last, owner ruling); counted attempts 1 of 2 (attempt 1 green, so no second attempt was run); void runs 0; counted attempts 0 of 2; void runs 0.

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

| Screen                                               | Dump                                                       | Markers (bare resource ids; the tag is on the clickable View)                                                                                                                                                                          |
| ---------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Welcome carousel ("1 of 4", "Security, prioritized") | `002-walk-01.xml`                                          | `ChooseLoginButton`, `ChooseAccountCreationButton`                                                                                                                                                                                     |
| Landing "Log in to Bitwarden"                        | `003-walk-02.xml`                                          | `EmailAddressEntry` (EditText), `RegionSelectorDropdown` (shows "bitwarden.com"), `RememberMeSwitch`, `ContinueButton`, `CreateAccountLabel`                                                                                           |
| Region dialog "Logging in on"                        | `004-walk-03.xml`                                          | `AlertPopup`, `AlertTitleText`, three `AlertRadioButtonOption` rows (bitwarden.com, bitwarden.eu, Self-hosted), `DismissAlertButton`                                                                                                   |
| Self-hosted environment (run 47567332833)            | `005-walk-04.xml`, typed: `006-walk-05.xml`                | `ServerUrlEntry` (EditText), `SaveButton`, `CloseButton`; other fields `WebVaultUrlEntry`, `IdentityUrlEntry`, `IconsUrlEntry`                                                                                                         |
| Landing after Save                                   | `007-walk-06.xml`, email typed: `008-walk-07.xml`          | `EmailAddressEntry`, region value text "Self-hosted", toast "The environment URLs have been saved."                                                                                                                                    |
| Master password                                      | `009-walk-08.xml` (and `010-walk-28-final.xml`, identical) | `MasterPasswordEntry` (EditText, `password="false"` while empty), `PasswordVisibilityToggle`, `LogInWithMasterPasswordButton`, `LogInWithSsoButton`, `LoggingInAsLabel` ("Logging in as <email> on 10.0.2.2")                          |
| Master password, typed                               | `010-walk-09.xml`                                          | `MasterPasswordEntry` holds 32 bullets (the password is not in the dump)                                                                                                                                                               |
| Vault list, empty vault (run 47568927097)            | `011-walk-10.xml` (and `012-walk-10-final.xml`)            | `PageTitleLabel` text "My vault", `AddItemButton`, `VaultTab`, `SendTab`, `GeneratorTab`, `SettingsTab`, `CurrentActiveAccount`; an inline card "Import saved logins" with a "Get started" control and a "Close" button (not a dialog) |

Overlays between launch and the vault list: none seen. No permission dialog (no notification prompt appeared), no coach mark, no device-verification or 2FA screen, no forced
master-password change. The empty vault shows an inline "Import saved logins" card; the walk stopped on it without tapping, and nothing needs handling for the marker. The three
runs used the same fresh-launch walk; the frozen markers and their dumps are in `src/mobile/bitwarden/screens.ts`.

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

Vault list (run 47568927097, walk-10): Appium screenshot 703 bytes, 1 colour, dominant share 1.0000; `adb exec-out screencap -p` 2195 bytes, 1 colour, dominant share 1.0000;
page source 50375 characters, readable (124 tags); `dumpsys window` secure-related line `fl=LAYOUT_IN_SCREEN SECURE LAYOUT_INSET_DECOR SPLIT_TOUCH DRAWS_SYSTEM_BAR_BACKGROUNDS`.
Verdict: blank. The same numbers hold for the master-password screen, with the password typed and not typed. Window flags (`g3-*-window-secure-lines.txt`, from `dumpsys window`): the app's windows show `SECURE` in their
`fl=` lines on the landing screen and the dialog (`fl=LAYOUT_IN_SCREEN SECURE LAYOUT_INSET_DECOR ...`, `fl=DIM_BEHIND SECURE ...`); the `secure=false` line is a
different field. Consequence for this lane: screenshots are not usable as evidence, so the page source and logcat are the primary captures. The page source stays
readable on every screen. P3-X-SEC-003 stays open; nothing is asserted.

## G4 credential scan: so far

The password was not typed in this run, so nothing could leak yet. `bitwarden/redaction-counts-before.txt`: 41 files read, 0 hold a seeded value. Redaction: 0 files
changed; scan: 41 files scanned, 0 hits (job log, run 47566326293). `export-masks.mjs` masked 2 values for `vaultwarden`. Canary: `src/mobile/bitwarden/plumbing.test.ts`,
"G4 redaction and the scan canary" (a fixture dump and a fixture Appium log that hold the password make the scan report it, and the redaction removes it).
The Appium log redaction count for a run that types the password is still to be measured.

## G1, G2, G4, G5, G6 (after the third discovery run, 47568927097)

| Gate                            | Status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1 seeded login                 | reached in discovery (uncounted): welcome, region dialog (Self-hosted), server address `https://10.0.2.2:8449` from the seed's `tls.publicHttpsUrl` (typed, saved), email, master password, then the vault list (`011-walk-10.xml`, empty vault). Overlays on the way: none. This is not a counted attempt.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| G2 CA trust, shown              | shown. `diagnostics/container-qa-harness-vaultwarden-vaultwarden-1.log`: `21:05:30 GET /api/config => 200 OK`, `21:05:37 GET /api/devices/knowndevice => 200 OK`, `21:05:45 POST /identity/accounts/prelogin => 200 OK`, `21:05:45 POST /identity/connect/token => 200 OK`, `User qa-vault@p3.test logged in successfully. IP: 172.18.0.1`, then `GET /api/sync => 200 OK`. The app reached the server over https with the user-store CA and logged in. Vaultwarden does not log the user agent (harness ADR 0011); the emulator is the only client.                                                                                                                                                                                                                                                                        |
| G4 no credential in an artifact | `redaction-counts-before.txt`: before redaction the master password occurs 3 times in `appium-server.log` and in no other of the 76 files (the count is listed under two variable names, `VAULTWARDEN_ACCOUNT_MASTERPASSWORD` and `VAULTWARDEN_MASTERPASSWORD`, which hold the same value). The three places: the `mobile: type` HTTP request line, the driver's "Calling AppiumDriver.execute()" line, and Appium's own `adb shell input text` line. Redaction changed 1 file (`appium-server.log`); the scan after it found 0 hits in 76 files, both inside `run-wdio.sh` and in the separate step (job log). The page dump after typing shows 32 bullets. Canary: `plumbing.test.ts`, "G4 redaction and the scan canary". Logcat, the page dumps, `smoke.log`, `actions.log` and the Vaultwarden log held no occurrence. |
| G5 adb root                     | Phase A merged (PR #11). `adb root: ok on attempt 1 of 3` in all three runs.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| G6 stability                    | not started (the owner's 5 re-runs, after Phase 3)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

## Counted attempt 1: run 47571220534 (head 655a388), green

Job `p3-bw-spike`: job time 2m18s (21:26:50 to 21:29:08), emulator step 1m37s (cap 22 minutes). Step caps sum to 46 minutes, job timeout 57, margin 11. `1 passing (23s)`.
Artifact `p3-bw-spike-47571220534`, folder `bitwarden/`.

- **Verdict, client side:** the spec logged in as the seeded account over https and found `PageTitleLabel` "My vault", `AddItemButton` and `VaultTab` displayed (`vault-list` step). "Import saved logins" was not tapped. Overlays closed: none.
- **Verdict, server side:** the spec read the Vaultwarden log for the test window and found `POST /identity/connect/token => 200 OK` (`server side: 1 token grant line(s) in the window`). The window is in `run/vaultwarden-window.log`:
  `21:28:50 GET /api/config`, `21:28:53 GET /api/devices/knowndevice`, `21:28:58 POST /identity/accounts/prelogin => 200`, `21:28:58 POST /identity/connect/token => 200`,
  `User qa-vault@p3.test logged in successfully`, `GET /api/sync => 200`. A missing grant fails the test with a `SERVER-SIDE:` error (unit-tested in `server-log.test.ts`).
- **Typing:** the lane's own step (`src/mobile/bitwarden/typing.ts`, unit-tested): `mobile: type`, server and email read back and matching, the password 32 characters, never read back, never logged.
- **G0:** passed. The pinned APK fetched and verified, installed unmodified; CA `7d6fca86.0` owner system, mode 644, written before the session (`adb root: ok on attempt 1 of 3`); the harness answered over https.
- **G1:** passed (counted). Fresh launch, welcome, region dialog, Self-hosted, server address from the seed, email, master password, vault list. Overlays: none.
- **G2:** passed. The log above shows the app's requests over https with the user-store CA and the login. Vaultwarden does not log the user agent (harness ADR 0011).
- **G3:** observation only. Login screen and vault list: Appium screenshot 703 bytes and `adb exec-out screencap -p` 2195 bytes, each 1 colour (dominant share 1.0000): blank. Page source readable (26369 characters on the
  login screen, 50375 on the vault list). `dumpsys window` shows `SECURE` in the app window flags. Accepted as product behaviour; page source and logcat are the primary evidence.
- **G4:** passed. Before redaction the master password occurs 3 times in `appium-server.log` and in no other of 43 files (`redaction-counts-before.txt`; two variable names, one value). Redaction changed 1 file; the scan
  found 0 hits in 43 files, twice (`run-wdio.sh` and the separate step). Canary: `plumbing.test.ts`, "G4 redaction and the scan canary". Harness down ran, and the guard found no harness containers left.
- **G5:** passed. Phase A (PR #11) is merged, `adb root: ok on attempt 1 of 3`, no void run.

## G6 stability: the owner's 5 re-runs of run 47571220534 (all attempts green)

Re-runs are attempts 2 to 6 of the same run. Every attempt booted the emulator, started the spec, logged in, found the vault markers, found the token grant in the Vaultwarden log
(`server side: 1 token grant line(s) in the window`), printed `1 passing`, redacted 1 file (`appium-server.log`, 3 occurrences before), scanned 43 files with 0 hits, and found no harness
containers left. Numbers from the run and job logs.

| Attempt | Kind    | Result  | Emulator step | Job time | Spec time |
| ------: | ------- | ------- | ------------- | -------- | --------- |
|       1 | counted | success | 1m37s         | 2m18s    | 23s       |
|       2 | re-run  | success | 1m49s         | 2m36s    | 25.6s     |
|       3 | re-run  | success | 1m45s         | 2m30s    | 23.9s     |
|       4 | re-run  | success | 1m32s         | 2m17s    | 21.5s     |
|       5 | re-run  | success | 1m45s         | 2m27s    | 24s       |
|       6 | re-run  | success | 1m41s         | 2m20s    | 23.4s     |

Run 47571836109 (head 655a388 plus the evidence commit, a docs push) also ran `p3-bw-spike` and was green (job 2m32s). It is not counted.

- **G6: passed.** 5 of 5 re-runs green, plus the counted attempt. No failure, so no failure label, stack capture or void run applies; the `adb root` retry was never needed (the preparation succeeded each time).
- **Failures:** none. No PRODUCT BUG (SUSPECTED) is raised: the main thread-blocking pattern of P3-EX-BUG-001 did not appear in any run. F5 (`runBlocking` in `SdkClientManagerImpl`) was never exercised as a hang.
- **Label for the lane: stable.** For this scope only: seeded login on a fresh install to an empty vault, against Vaultwarden 1.37.5 over https.
- **What the evidence does not show:** vault items (none created, so decryption of a real item on Android is untested); a second launch without clearing data (unlock instead of login); 2FA, organisations, autofill, passkeys, push; a larger vault (F7 lists search ANRs at thousands of entries);
  runs on another emulator image or a physical device; the user agent on the server side; a screenshot of any screen (FLAG_SECURE, accepted); the same behaviour on another Bitwarden release.
- **Proposed next step (not applied):** promote the lane to a smoke with the owner's id (default `P3-BW-SMOKE-001`) and add one gate: create one login item, lock, and unlock, so decryption on Android is shown. The id enters the README pass table only after the owner confirms it.
