# P3 X phase 0 discovery results

Branch chore/2026-12-06-p3-x-phase0-discovery. Source of the probe results: the artifact p3-x-discovery of CI run 47670501096, job p3-x-discovery, read from the files `01-runner-tooling.txt` to `08-alarm-clock.txt`. Source verification: a read-only check of the case list against clones of the pinned upstream tags (desk research, no run). The results below are copied from the artifacts; nothing is added beyond the data.

The probe jobs (`p3-x-discovery`, `p3-x-fixture-probe`, `p3-x-fixture-build`) and their scripts were temporary. They were removed before this branch was marked ready and can be read at commit a54e6f0 in the branch history. The fixture that replaced the throwaway probe app is `fixture-app/`, built by `scripts/ci/build-fixture.sh`; its build and emulator checks passed in CI run 47675576725 (attempt 2).

## (a) Run and what ran

- Run 47670501096, job p3-x-discovery, script `scripts/ci/x-discovery.sh`.
- Runner step `runner` (ubuntu-latest, no emulator): `command -v` for aapt2, d8, apksigner, zipalign, javac and keytool; `ls` of the SDK build-tools directory; `java -version`.
- Emulator step `emulator` (reactivecircus/android-emulator-runner v2.38.0, API 34, x86_64, target default): identity and build properties; `su` probes; the backup manager (`bmgr`), which was off at the start and was restored to off by the script; autofill settings and `cmd autofill`; clipboard; TTS; `locksettings help`; `dumpsys alarm`; the `auto_time` setting.
- All probes ran. Every command's output and exit code is in the artifact. Each probe was bounded by `timeout` and was not retried.

## (b) Probe results

| Probe                    | Command                                                               | Result (as in the artifact)                                                                                                                              | Exit               |
| ------------------------ | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| Tools on PATH            | `command -v aapt2`, `d8`, `apksigner`, `zipalign`                     | `MISSING` for each of the four                                                                                                                           | 0 (wrapper `echo`) |
| Java tools on PATH       | `command -v javac`, `keytool`                                         | `/usr/bin/javac`, `/usr/bin/keytool`                                                                                                                     | 0                  |
| SDK build-tools          | `ls -la /usr/local/lib/android/sdk/build-tools`                       | Six version directories: 34.0.0, 35.0.0, 35.0.1, 36.0.0, 36.1.0, 37.0.0. Contents of each version were not listed.                                       | 0                  |
| SDK build-tools, again   | same listing, run for the `ANDROID_HOME` and `ANDROID_SDK_ROOT` paths | Same six directories. The three listings are identical, which suggests both variables pointed at that path on the runner; their values were not printed. | 0                  |
| Java version             | `java -version`                                                       | OpenJDK 25.0.5.1 (Temurin 25.0.5.1+2)                                                                                                                    | 0                  |
| Build type and API       | `getprop ro.build.type`, `ro.build.version.sdk`                       | `userdebug`, `34`                                                                                                                                        | 0                  |
| Identity before root     | `adb shell id`                                                        | `uid=2000(shell) gid=2000(shell)`, context `u:r:shell:s0`                                                                                                | 0                  |
| Unprivileged `su`        | `adb shell su 2000 -c id`                                             | `su: failed to exec -c: No such file or directory`                                                                                                       | 1                  |
| Unprivileged `su`        | `adb shell su shell -c id`                                            | `su: failed to exec -c: No such file or directory`                                                                                                       | 1                  |
| Backup manager at start  | `bmgr enabled`, `bmgr list transports`                                | `Backup Manager currently disabled`; `No transports available.`                                                                                          | 0, 0               |
| Root                     | `adb root`                                                            | `restarting adbd as root`                                                                                                                                | 0                  |
| Backup manager on        | `bmgr enable true`, `bmgr enabled`, `bmgr list transports`            | `Backup Manager now enabled`; `currently enabled`; `* com.android.localtransport/.LocalTransport`                                                        | 0                  |
| Backup manager restored  | `bmgr enable false`                                                   | `Backup Manager now disabled` (the script restored it because it was off at the start)                                                                   | 0                  |
| Autofill setting         | `settings list secure`, grep autofill                                 | `autofill_service=` (empty)                                                                                                                              | 0                  |
| Autofill list            | `cmd autofill list`                                                   | Exception: `Argument expected after "list"`                                                                                                              | 255                |
| Autofill instant service | `cmd autofill get bind-instant-service-allowed`                       | `false`                                                                                                                                                  | 0                  |
| Clipboard dump           | `dumpsys clipboard \| head -80`                                       | No output                                                                                                                                                | 0                  |
| Clipboard shell          | `cmd clipboard`                                                       | `No shell command implementation.`                                                                                                                       | 0                  |
| TTS package              | `pm list packages`, grep tts or speech                                | No output (no matching package)                                                                                                                          | 1 (grep)           |
| TTS default              | `settings get secure tts_default_synth`                               | `null`                                                                                                                                                   | 0                  |
| Lock settings            | `locksettings help`                                                   | Lists `set-pin`, `clear`, `verify` and the other commands. No PIN was set.                                                                               | 0                  |
| Alarm service            | `dumpsys alarm \| head -5`                                            | `Current Alarm Manager state:`, `version=1`, `min_futurity=+5s0ms`, `min_interval=+1m0s0ms`                                                              | 0                  |
| Automatic time           | `settings get global auto_time`                                       | `1`                                                                                                                                                      | 0                  |

Notes on the table:

- The `su 2000` and `su shell` probes were the only `su` forms tried. `su 0` was not tried.
- `bmgr list transports` before `adb root` showed no transports. After `bmgr enable true` it showed the local transport. `bmgr backupnow` has not been run yet.
- `dumpsys clipboard` printed nothing. The sensitive flag cannot be read from the shell on this image as far as these probes show.
- `cmd autofill list` needs an argument, so its exit code 255 is a usage error, not a missing service.

## (c) Corrections to the case list

The source check compared the case list with the pinned clones. These are the corrections. Line numbers are from the pinned clones and may drift.

1. P3-AF (document_url): the claim that `document_url` is re-exported at `engine/crates/engine/src/lib.rs:146` is wrong. Lines 146 to 148 re-export other items. The claim that nothing calls `document_url` outside `links.rs` is correct (definition at `links.rs:93`).
2. P3-BW-INTENT-002: the claim that `validate()` guards only the auth callback is wrong. It is called from `MainActivity.kt` (110, 140, 146), `AutofillCallbackActivity.kt` (32, 41, 45), `AccessibilityActivity.kt` (17, 23, 27) and `AuthCallbackActivity.kt` (26). It replaces extras that fail to unparcel. It is not a content check, so the claim holds only in that weaker form.
3. P3-BW-INTENT-002: the claim of plain `getParcelableExtra` is wrong wording. `PasswordlessRequestDataUtils.kt` (25-26) and `AutofillIntentUtils.kt` (132-141) use the typed `getSafeParcelableExtra` wrapper (`IntentExtensions.kt` 17-19 for `Intent`, 25-27 for `Bundle`). It does no content check.
4. P3-BW-INTENT-001: the SSO replay question is resolved. The SSO flow is a buffered shared flow with replay 0 by default (`AuthRepositoryImpl.kt` 238-240; `SharedFlowExtensions.kt` 9-10).
5. P3-BW-BACKUP-001 and P3-AF-BACKUP-001: the `bmgr` positive control needs `bmgr enable true` before it can count. Existing evidence says the manager is off on this image (`docs/evidence/p3-bw-lane2.md` lines 22 and 85; `tests/lane-bitwarden/bitwarden.masvs.spec.ts` 43-48).
6. P3-OT-LEAK-001: the BACKLOG reference is `docs/BACKLOG.md` lines 38-39. Line 25 is an unrelated sentence.
7. P3-AF-INTENT-001: the exported attributes are at `AndroidManifest.xml` lines 44 and 155. Lines 43 and 152 hold the `android:name` attributes.
8. P3-AF-PDFACT-001: the scheme allow-list constant is at `links.rs:40`, with its comment at 36-39.
9. P3-OT-SYNC-001: the device field is at `docs/sync.md:30`, not 29.
10. P3-BW-LEAK-001: the path is `ui/src/main/kotlin/com/bitwarden/ui/platform/components/util/BitwardenPasswordVisualTransformation.kt`.

## (d) What this changes

- Backup positive control: it is possible. After `bmgr enable true` the local transport is listed. Whether `bmgr backupnow` produces a dataset is not yet known; the fixture probe job tests it.
- AF-LEAK-002 part (b) (read-aloud): there is no TTS package and `tts_default_synth` is `null`. Without a TTS engine this part cannot be observed on this image. It is a candidate for a documented environment gap (`namedSkip()`), not an `expectedDefect()`. No decision has been applied.
- Clipboard sensitive flag: `dumpsys clipboard` prints nothing and `cmd clipboard` has no shell command. Reading `IS_SENSITIVE` needs a fixture app that reads the clip description itself. The fixture probe job tests this.
- Autofill: the `autofill_service` setting exists and is empty. Enabling a service through settings is not yet shown, and the autofill picker has not been dumped.
- Lock screen: `locksettings set-pin` is listed in the help. It has not been run, so the lock-screen notification probe is still open.
- Clock: `auto_time` is 1, so the clock-skew probe must turn it off first and restore it afterwards. Nothing was changed in this job.

## (e) Still unverified

- `bmgr backupnow` on the fixture package, and the local transport dataset location.
- Clipboard `IS_SENSITIVE` read through a fixture app.
- Autofill service enablement through `settings put secure autofill_service`, and the picker for a lookalike package.
- `su 0`, which the OpenTodo probes assume. Only `su 2000` and `su shell` were tried, and both failed.
- Unprivileged `am start` or broadcast results for the Bitwarden exported activity and the OpenTodo receivers and AlarmActivity. Only `adb shell id` ran.
- `aapt2 version` and the contents of the build-tools directories. `platforms/android.jar` was not probed. Whether d8, apksigner or zipalign exist inside a build-tools directory is not known.
- Lock-screen notification text with a PIN (`locksettings set-pin`).
- Recents thumbnails, Artefact link intents, Artefact cache residue, Artefact JavaScript memory, dynamic backup for Artefact, OpenTodo WebView residue, OpenTodo clock skew, Bitwarden 2FA replay and Bitwarden page-source masks.
- Source claims not checked in the desk research: Artefact `engine/DocumentFiles.kt:159` (share folder emptied); Bitwarden "no call site passes `isSensitive=false`"; Bitwarden `FilledDataBuilderImpl.kt` 176-195; Bitwarden `CipherMatchingManagerImpl.kt` 195-246; OpenTodo "adb backup returns nothing on API 34".
- External claims, not checked: the Android documentation for BW-AUTOFILL-002 (only browsers should set it); the Google device-to-device transfer note for `allowBackup` on API 31 and later.

## (f) Fixture probe results (CI run 47673265017, job p3-x-fixture-probe)

Second probe run. Facts from the job artifacts only. The fixture is this repo's own source (`scripts/ci/x-fixture-probe/`), built in CI, never a product APK.

Build:

- Build tools 37.0.0 and the `android.jar` of `android-37.2-beta3` were selected. That platform is a beta. The real fixture will pin `android-34`.
- Every build command exited 0: `aapt2 compile`, `aapt2 link`, `javac --release 17`, `d8`, `zip`, `zipalign`, `keytool` (PKCS12) and `apksigner sign`.
- The APK is 12713 bytes.
- `apksigner verify` reports v2 true, v3 true, v1 false, and one signer.
- The Java 25 `apksigner` warnings (restricted `System::loadLibrary` call) are harmless. The exit code was 0.

Clipboard:

- The fixture logged `clip sensitive=true` after its window got focus. This proves the read route for the fixture's own clip only. It does not show that another app's clip carries the flag.

Backup:

- `bmgr enable true` printed "Backup Manager now enabled", and `bmgr enabled` then reported enabled.
- `bmgr backupnow com.p3probe.fixture` ended with "Backup finished with result: Success".
- The local transport dataset is at `/data/data/com.android.localtransport/files/1/_full/com.p3probe.fixture`.
- `dumpsys backup` lists the package under "Ever backed up".
- `bmgr backupnow com.android.settings` also ended with Success.

Autofill:

- `settings put secure autofill_service com.p3probe.fixture/.FixtureAutofillService` was accepted, and `settings get` returned the same value.
- `dumpsys autofill` shows it as `defaultService`, with a "Service at 0" block and a service UID.
- That dump shows "No sessions" and `showsFillUi: false`, because no field had focus.
- Reset with `settings put secure autofill_service null` worked, and `settings get` returned `null`.

Still unverified after this run:

- The `bmgr backupnow` output and the dataset for an app with `allowBackup=false`.
- The clip of another app, and whether it carries the sensitive flag.
- The autofill picker in the page source.
