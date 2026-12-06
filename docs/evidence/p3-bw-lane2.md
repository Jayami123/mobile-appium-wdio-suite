# P3 Bitwarden lane 2 evidence (running log)

Branch feat/2026-12-06-p3-bw-lane2. The app is FLAG_SECURE: the page source, `dumpsys window`, logcat, the Vaultwarden log and root file scans are the evidence.

## Runs

| Run | Head | Kind | Result | Notes |
| --- | ---- | ---- | ------ | ----- |

| 47641127745 | c684c12 | counted 1 of 5 | masvs: MASVS-001 and 002 green, 003 red; screen: 3 red; net: red | see "Counted run 1" |

| 47642221506 | e94c5dc | counted 2 of 5 | p3-bw-l2-masvs, p3-bw-l2-screen, p3-bw-l2-net all green (7 cases) | see "Counted run 2" |

| 47644013449 | 2f92d29 | extra 1 (docs push) and the owner re-runs | all 7 Bitwarden jobs green in all 11 attempts | see "Owner re-runs" |

Budget used: discovery 1 of 1, counted 2 of 5, void 0, extra 1.

## Discovery (run 47639882473; artifacts p3-bw-l2-disc-a and p3-bw-l2-disc-b)

Job times: disc-a 229 s (emulator 183 s, wdio 1 m 39 s), disc-b 296 s (emulator 245 s, wdio 2 m 35 s). Failed probes, all TEST BUG in my walker: `manifest-as-built` (my parser did not read aapt2's full-namespace attribute names; fixed and checked against the real file), `clipboard-setting` (read the alert text of a list dialog), `offline-edit` (typed into a field that already held the name, so the read-back differed), `sync-after-reconnect` (the walker was still on the edit screen).

**MASVS-001.** `aapt2 dump xmltree` of the built APK: `allowBackup=false` (line 80), `fullBackupContent` (83), `dataExtractionRules` (87) present; 13 exported components: the 10 of the source manifest (MainActivity, AutofillCallbackActivity, AuthCallbackActivity, AutofillService, AccessibilityService, CredentialProviderService, the three tile services, AuthenticatorBridgeService) plus 3 merged androidx library components, each guarded by a permission: `SystemJobService` (BIND_JOB_SERVICE, line 448), `DiagnosticsReceiver` (DUMP, 474), `ProfileInstallReceiver` (DUMP, 501). `dumpsys package` flags: `HAS_CODE ALLOW_CLEAR_USER_DATA`, no ALLOW_BACKUP. `bmgr enabled`: "Backup Manager currently disabled"; `bmgr backupnow` printed "Running incremental backup for 1 requested packages" (the manager is off, so this proves little; the manifest flags are the oracle). Six hostile intents to MainActivity while locked (forged `bitwarden://sso-callback`, `otpauth://totp`, `bitwarden://duo-callback`, empty extras, a 40,000 character extra, an unknown action): every `am start` reported Status ok, WARM, foreground stayed Bitwarden, the unlock screen stayed, the item name was not in the page source, 0 crashes, 0 token requests.

**MASVS-002.** Root scan of /data/data/com.x8bit.bitwarden and /data/user_de/0/com.x8bit.bitwarden for the item name, username, password, the master password, "eyJ" and "Bearer ": 0 hits locked and 0 unlocked. There was no positive control, so the counted spec adds one (the seed email or the package name must be found somewhere) before it trusts a zero.

**MASVS-003.** Logcat counts (after the last `logcat -c` of the intent loop): 0 for the master password, item password, item name, "Bearer ", "eyJ". The counted spec must not clear logcat mid-run.

**MASVS-004.** `dumpsys window windows`, `fl=` of the app window: SECURE on the vault list, the item view with the password revealed and the generator; with "Allow screen capture" on, `fl=` has no SECURE; off again, SECURE is back. The switch opens the dialog "Allow screen capture: Are you sure you want to turn on screen capture?" (`AcceptAlertButton`); turning it off opens no dialog. Recents: Home then `KEYCODE_APP_SWITCH` shows the launcher's overview (foreground com.android.launcher3) with the task card (desc "Bitwarden") and its thumbnail node `com.android.launcher3:id/snapshot`, bounds [66,92][254,468] in the 320x640 screen; the `adb exec-out screencap` of it shows a blank near-white card with the Bitwarden icon (file recents-screencap.png). The method for the case: region stats of that screencap with the Artefact png-stats helper, with a negative control (capture allowed).

**MASVS-005.** `mobile: getClipboard` works on this image: after Copy it returned the sentinel, and it was empty 9.3 s after the first read with "10 seconds" chosen (the choice was made through an `AlertRadioButtonOption` row with the text "10 seconds"). `dumpsys clipboard` printed nothing, so the sensitive flag is not readable (recorded; D10 allows this).

**NET-001.** `cmd connectivity airplane-mode enable` works on this image (the host ping to 10.0.2.2 failed, and answered again after disable). After force-stop and relaunch offline, the unlock screen appeared, the unlock worked and the item was listed. The offline edit behaviour was not captured (walker bug); the counted run records it first and pins it afterwards.

**A11Y-001.** `wm density`: Physical density 160, so 1 px = 1 dp. Audit of the landing screen (6 interactive nodes), the Logins list with one item (9) and the item view (10): 0 violations in each. The unlock screen was not audited yet.

Source-manifest line numbers, as built: the dump agrees with AndroidManifest.xml at v2026.11.1-bwpm for allowBackup, fullBackupContent and dataExtractionRules and for the 10 exported lines.

## Counted run 1 (47641127745, head c684c12)

Green: P3-BW-MASVS-001 (exported set equals the source allowlist plus the three guarded androidx entries, allowBackup false, no ALLOW_BACKUP in the package flags, six hostile intents: locked, no crash, no token request) and P3-BW-MASVS-002 (zero hits locked for the item name, username, password, master password, "eyJ" and "Bearer "; the scan control found the seed email in `shared_prefs/com.x8bit.bitwarden_preferences.xml` and the package name in `cache/oat_primary/x86_64/base.art`; unlocked also 0). All red cases are TEST BUG:

| Case            | Cause and what it recorded                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P3-BW-MASVS-003 | The Appium server log is one file for the whole wdio run, so the count (15) included the earlier cases' typings (5 typings x 3 lines). The spec now counts its own delta over its two typings. Logcat: 3930 lines, 0 master password, 0 item password, 0 token shapes.                                                                                                                                                                                                                                                                                      |
| P3-BW-MASVS-004 | Every flag assertion passed live: SECURE on the unlock screen, the vault list, the item view with the password revealed and the generator; with capture allowed no SECURE; recents thumbnail blank (non-background share 0.0093), and 0.3001 with capture allowed. The failure came later, in restoring the setting: the Settings tab remembers its last page (Other), where `OtherSettingsButton` does not exist. `openOtherSettings` handles both. The blank limit was 0.01, too close to the measured 0.0093; it is now 0.03, between 0.0093 and 0.3001. |
| P3-BW-MASVS-005 | The 10 second choice and Copy worked (the chooser then read "10 seconds. Clear clipboard"); the second `chooseClear` hit the same remembered-page problem.                                                                                                                                                                                                                                                                                                                                                                                                  |
| P3-BW-A11Y-001  | Landing 6 nodes, unlock 5, vault list with one item 9, all 0 violations. The item view audit ran before the screen had opened (0 nodes); the spec now waits for "View login".                                                                                                                                                                                                                                                                                                                                                                               |
| P3-BW-NET-001   | Recorded behaviour: with airplane mode on, saving an edit is refused with the alert "Internet connection required: Please connect to the internet before continuing." The test then went Back to the item view, which has no tab bar; `leaveToTabs` closes screens until the tab bar is shown. The edit is refused, so the pinned outcome is: the server keeps the original name, one cipher.                                                                                                                                                               |

## Counted run 2 (47642221506, head e94c5dc): all seven cases green

Main (OpenTodo lane 2, b4c1705) was merged by hand first: the only conflict was the end of `pr.yml`, where both sides appended jobs; main's file was taken whole and the three lane 2 jobs were appended again (the diff against main removes no line), `npm run check` 344 tests green, actionlint clean.

| Case            | Job             | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P3-BW-MASVS-001 | p3-bw-l2-masvs  | green: allowBackup false, `fullBackupContent` and `dataExtractionRules` present; the built APK exports the 10 source components plus the 3 guarded androidx entries and nothing else; no ALLOW_BACKUP in the package flags; six hostile intents (forged `bitwarden://sso-callback`, `otpauth://totp`, `bitwarden://duo-callback`, empty extras, a 40,000 character extra, an unknown action) left the app locked, with no item name in the page source, no crash and no token request |
| P3-BW-MASVS-002 | p3-bw-l2-masvs  | green: 0 plaintext hits locked (item name, username, password, master password, "eyJ", "Bearer "); control found the seed email and the package name; unlocked 0 (recorded)                                                                                                                                                                                                                                                                                                           |
| P3-BW-MASVS-003 | p3-bw-l2-masvs  | green: logcat 4,020 lines with 0 master password, 0 item password, 0 token shapes; the Appium log shows the master password 6 times for this case (3 per typing, 2 typings), all in the known typed lines; log out was not exercised (the account menu path was tried and recorded, no dump of a "Log out" entry exists)                                                                                                                                                              |
| P3-BW-MASVS-004 | p3-bw-l2-screen | green: SECURE on the unlock screen, vault list, item view with the password revealed and the generator; absent with "Allow screen capture" on and back after turning it off; recents thumbnail blank (non-background share 0.0093) and with capture allowed 0.3000. This records the Bitwarden part of P3-X-SEC-003; whether it closes it is the owner's call                                                                                                                         |
| P3-BW-MASVS-005 | p3-bw-l2-screen | green: the clipboard held the copied password right after Copy and was empty 11.8 s later with "10 seconds"; with "Never" it still held it after 20 s. The sensitive flag is not readable on this image (`dumpsys clipboard` prints nothing): recorded, not asserted                                                                                                                                                                                                                  |
| P3-BW-NET-001   | p3-bw-l2-net    | green: offline (the host ping fails) the app unlocks and lists the item with no request in the Vaultwarden log; Save offline is refused with "Internet connection required: Please connect to the internet before continuing."; after reconnect the server holds one cipher with the original name                                                                                                                                                                                    |
| P3-BW-A11Y-001  | p3-bw-l2-screen | green, no allowlist entry: landing 6 interactive nodes, unlock 5, vault list with one item 9, item view 10; 0 names missing and 0 targets under 48 dp (density 160, so 1 px = 1 dp)                                                                                                                                                                                                                                                                                                   |

No P3-BW-BUG finding, no PARTIAL case.

## Margins (rule 11)

| Job             | Emulator step (cap 1320 s) | Job time (timeout 57 min) | Step caps                              | wdio time (cap 840 s) |
| --------------- | -------------------------- | ------------------------- | -------------------------------------- | --------------------- |
| p3-bw-l2-masvs  | 280 s                      | 331 s                     | 1+1+3+1+5+5+22+3+1+2+2 = 46, margin 11 | 187 s (3 tests)       |
| p3-bw-l2-screen | 304 s                      | 350 s                     | 46, margin 11                          | 225 s (3 tests)       |
| p3-bw-l2-net    | 172 s                      | 231 s                     | 46, margin 11                          | 85 s                  |

The worst emulator step is 304 s of 1320 s. No timeout or cap was raised. Time passages: 3 s after each hostile intent, 1.5 s and 2 s around the recents overview, 20 s for the "Never" control (longer than the 10 s job plus the measured 11.8 s), 3 s for the radios, 8 s for the sync; each has a comment with its reason.

## Decisions as applied

D10 clipboard read through `mobile: getClipboard` (worked); D11 airplane through `cmd connectivity airplane-mode`, offline proven by a ping to 10.0.2.2 (worked); D12 two discovery jobs, removed in their own commit (7a952be); job groups as planned, from the timings above. The allowlist for the exported set is the source manifest (10 entries with line numbers) plus 3 guarded androidx entries read from the built manifest (lines 448, 474, 501 of the discovery artifact), each pinned with its permission.

## Found, not fixed

- The offline edit is refused with a clear message, so there is no queued-write behaviour to test.
- The sensitive-clip flag on the clipboard cannot be read here (no `dumpsys clipboard` output); an API-34 route that reads the clip description is a possible follow-up.
- Log out was not exercised in MASVS-003 (no known path in a dump).
- `bmgr` reports the backup manager disabled on this image, so the manifest flags are the backup oracle.

## Owner re-runs (run 47644013449, head 2f92d29)

The docs push on 2f92d29 (extra 1) ran green for every Bitwarden job. The owner then re-ran it; the API shows 11 attempts (the original and 10 re-runs, read through `actions/runs/<id>/attempts/<n>/jobs`). **In every attempt all seven Bitwarden jobs were green** (p3-bw-smoke, p3-bw-l1-lock, p3-bw-l1-server, p3-bw-l1-rate, p3-bw-l2-masvs, p3-bw-l2-screen, p3-bw-l2-net): 5 of 5 is met with room to spare, void none for Bitwarden.

Attempts 3 to 11 also show one red job outside this lane, `p3-af-l1-edit (af-l1-state)`, the Artefact STATE case already in the backlog as an intermittent crash (it was green in attempts 1 and 2). It is not a Bitwarden job and this PR changes no Artefact file. Because `gh run rerun` re-runs every job, that red made the run conclusion "failure"; it is not counted against lane 2.

Lane 2 job times over the 11 attempts: masvs 277 to 319 s, screen 314 to 350 s, net 189 to 208 s (the worst, 350 s, is far under the 57 minute job timeout; every job keeps margin 11).

Green: run 47644013449, 5 of 5 owner re-runs on 2f92d29 (10 re-runs, all 7 Bitwarden jobs green each time).
