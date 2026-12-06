# P3 Bitwarden lane 2 evidence (running log)

Branch feat/2026-12-06-p3-bw-lane2. The app is FLAG_SECURE: the page source, `dumpsys window`, logcat, the Vaultwarden log and root file scans are the evidence.

## Runs

| Run | Head | Kind | Result | Notes |
| --- | ---- | ---- | ------ | ----- |

Budget used: discovery 1 of 1, counted 0 of 5, void 0, extra 0.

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
