# P3 Bitwarden lane 1 evidence (running log)

Branch feat/2026-12-06-p3-bw-lane1, PR #16 (draft). PR 0 (CLAUDE.md, v0.6.17 and Vaultwarden) is draft PR #14, state open when this was written. Screenshots are blank (FLAG_SECURE): the page source, the Vaultwarden log and the runner's REST answers are the evidence.

## Runs

| Run         | Head    | Kind                         | Result                                                               | Notes     |
| ----------- | ------- | ---------------------------- | -------------------------------------------------------------------- | --------- |
| 47577930959 | 9622959 | discovery 1 of 2 (uncounted) | job green (continue-on-error, never asserts); 12 of 34 probes failed | see below |

| 47612133565 | 86b7b04 | discovery 2 of 2 (uncounted, final, approved by the owner) | job green (continue-on-error); most probes failed | see "Discovery run 2" |

| 47613435246 | f48c178 | counted 1 of 5 | p3-bw-smoke, l1-lock, l1-server, l1-rate red; IDOR-001 green | see "Counted run 1" |

| 47614461719 | cf06b56 | counted 2 of 5 | l1-rate green; smoke, l1-lock, l1-server red | see "Counted run 2" |

| 47615338205 | 6f0a844 | counted 3 of 5 | l1-server (4 cases) and l1-rate green; smoke and l1-lock red | see "Counted run 3" |
| 47616338059 | f0000c3 | counted 4 of 5 | smoke, l1-server, l1-rate green; l1-lock red | see "Counted run 4" |

| 47617228417 | f907055 | counted 5 of 5 | all four jobs green: p3-bw-smoke, p3-bw-l1-lock, p3-bw-l1-server, p3-bw-l1-rate | see "Counted run 5" |

| 47618099111 | 11c798a | extra 1 (docs push) | p3-bw-smoke, l1-lock, l1-server green; p3-bw-l1-rate red | see "Extra run 1" |

Budget used: discovery 2 of 2, counted 5 of 5, void 0, extra 1 (47618099111) plus 1 more extra, owner-approved (the window fix, run 47620378483, head 9687579).

## Checks

`npm run check`: 190 tests, 190 pass, 0 fail, 0 skipped. actionlint 1.7.12 on pr.yml: clean. The job `p3-bw-l1-discovery`: caps 1+1+3+1+5+5+22+3+1+2+2 = 46 in a 57 minute job (margin 11). Spec time 3 min 17 s (22:39:32 to 22:42:49) with 12 failed-probe waits of up to 10 s.

## What discovery settled (dumps under artifact p3-bw-l1-discovery-47577930959, bitwarden/run/)

Label for every failed probe: TEST BUG (the walker did not handle a screen), not a product finding.

Screens and tags, all from dumps:

- Add item type chooser (011-after-add-item-tap.xml): `AlertPopup`, title "Type", rows `AlertSelectionOption` with text Login, Card, Identity, Secure note, Folder, and `DismissAlertButton` (Cancel).
- Choosing Login opened an overlay (012-after-type-chooser-login.xml): "Bitwarden Autofill Service", `AlertContentText`, only `AcceptAlertButton` (desc "Okay"). It stayed up for the following probes (013 to 016 show it), so the add-item fields were not reached. This is an overlay the lane must handle: whether Back dismisses it, or "Okay" leaves the app, is not yet known.
- Settings (023-after-settings-tab.xml): `AccountSecuritySettingsButton`, `AutofillSettingsButton`, `VaultSettingsButton`, `AppearanceSettingsButton`, `OtherSettingsButton`, `AboutSettingsButton`; tab ids `VaultTab`, `SendTab`, `GeneratorTab`, `SettingsTab`.
- Account security (024-after-account-security.xml): `VaultTimeoutChooser` (desc "15 minutes. Session timeout"), `VaultTimeoutActionChooser` (desc "Lock. Session timeout action"). The setting is called "Session timeout" in this build. **`LockNowLabel` is not on this screen and is in no dump** (F10 refuted for that tag): where Lock sits is not yet known.
- Session timeout dialog (025-after-vault-timeout-chooser.xml): `AlertPopup`, title "Session timeout", rows `AlertRadioButtonOption` (clickable View) with name in `AlertRadioButtonOptionName`: Immediately, 1 minute, 5 minutes, 15 minutes (selected, clickable=false), 30 minutes, 1 hour, 4 hours; `DismissAlertButton`.
- Other (033-after-other-sync-now.xml): `SyncOnRefreshSwitch`, `SyncNowButton`, `LastSyncLabel`, `ClearClipboardChooser` (desc "Never. Clear clipboard"), `AllowScreenCaptureSwitch`; after the tap the text "Syncing complete" shows. F10 confirmed for these.
- Vault list header (010-after-vault-list.xml): `CurrentActiveAccount` (clickable), `HeaderBarOptionsButton` (desc "More options"), `AddItemButton`.
- Two-step screen as user C (048-after-c-two-step-screen.xml, 049): title "Authenticator app", an `EditText` with no resource id and the label "Verification code", a "Remember" switch, and "Continue" as a content description (not text, no id). My walker tapped it by text and failed (TEST BUG).
- Signed-out landing after the security-stamp reset (061-after-stamp-then-sync.xml): the landing "Log in to Bitwarden" with the email field holding the seeded email. After one security-stamp reset and Sync now, the app is signed out.

Server side (vaultwarden-final.log):

- The log shows route templates and handler names, not concrete ids or queries: `(post_ciphers) POST /api/ciphers => 200 OK`, `(get_cipher) GET /api/ciphers/<cipher_id> => 400 Bad Request`, `(sync) GET /api/sync?<data..> => 401 Unauthorized`. The reader in `server-window.ts` works on these shapes.
- The runner and the app show the same client IP in "logged in successfully": 172.18.0.1 (all five lines). So the runner's grants and the app's share one rate-limit key (SESS-003 can spend the burst from the runner), and the runner's grants count in the same log as the app's (D3).
- IDOR as the seeded user on user B's cipher: GET => 400, PUT => 422, DELETE => 400. The reviewer's source reading said 400 for PUT's write check; the real answer is 422 (put_cipher). Recorded as observed.
- Two-step: with 2FA enabled, a grant without a code gives 400 with body field names `MasterPasswordPolicy, TwoFactorProviders, TwoFactorProviders2, error, error_description`. `POST /api/two-factor/get-authenticator` and `POST /api/two-factor/authenticator` => 200 with a TOTP code from `totp.ts`.
- Security stamp: `POST /api/accounts/security-stamp` => 200, then the app's next `GET /api/sync` => 401 (SESS-001 path confirmed).
- Runtime users: register (verification, finish) => 200, and `POST /api/accounts/delete` => 200 for both.
- Cipher oracle: the runner listed 0 ciphers because the item was never saved (the overlay). F12 (cipher key) is not settled.

## Not settled (needs a second discovery pass, not allowed by the budget)

The add-item field tags and Save, the item view, the edit screen (RACE-001), the unlock screen after a lock, the wrong-password text (LOCK-003), where Lock is (SMOKE-001, LOCK-001/002/003), the two-step Continue and the wrong-code error (SESS-002), and the cipher key (F12).

## Found, not fixed

- package.json description names only Element X and OpenTodo (shared file): chore: update the package description.
- The two spike follow-ups (D16) wait for the closeout.

## Discovery run 2 (47612133565, final)

Label: TEST BUG (mine). I changed the type-chooser selector to the shared id `AlertSelectionOption`, which matches five rows (strict mode violation), so the tap on Login failed, the add-item screen and the autofill dialog were never opened, and every later probe ran on the wrong screen. The autofill dialog's text and dismissal path were therefore not captured live. Nothing was enabled: the autofill service was never touched.

What the run did settle:

- Two-step screen as C: the code field is located by class and position, `android=new UiSelector().className("android.widget.EditText").instance(0)`, with exactly 1 EditText on the screen. A wrong code gives the text "An error has occurred". "Continue" is a content description.
- Unchanged from run 1: the same client IP 172.18.0.1 for the runner and the app; IDOR statuses GET 400, PUT 422, DELETE 400; the 2FA body field names; the security-stamp reset then a 401 on the app's `GET /api/sync`.

What the source at Bitwarden Android v2026.11.1-bwpm says (read, not yet seen in a dump; each is settled by the first counted run):

- The "Bitwarden Autofill Service" dialog is `DialogState.InitialAutofillPrompt` (VaultAddEditScreen.kt lines 546 to 550); its `onDismissRequest` sends `InitialAutofillDialogDismissed` (lines 277 to 278), so Back dismisses it. The lane dismisses it with Back, and with Okay only if Back does not. It never enables the service.
- Lock is in the vault list's overflow menu ("More options", `HeaderBarOptionsButton`): items "Sync" and "Lock" (VaultScreen.kt lines 245 to 253). It is not in Account security.
- `SaveButton` (VaultAddEditScreen.kt line 372), `LoginUsernameEntry` (VaultAddEditLoginItems.kt line 232), `LoginPasswordEntry` (line 283), `EditItemButton` on the item view (VaultItemScreen.kt line 274), `UnlockVaultButton` on the unlock screen (VaultUnlockScreen.kt line 334). The item name field has no tag in the files read; the lane uses the first EditText of the add-item screen and records it.

Deviation from the prompt (rule 22 and the first line of section 0): these tags come from the pinned source, not from a dump. They are used in counted run 1 and the failure folder of a miss shows the real screen. The unlock-screen error text (LOCK-003), the item view and the edit screen are also first seen in a counted run.

## Plan corrections

- LOCK-001/002/003 and SMOKE-001 lock through the vault overflow menu "Lock" (source), not "Lock now" in Account security. If the menu item is not found live, LOCK-001..003 use `VaultTimeoutChooser` = "Immediately" plus backgrounding (owner ruling, condition 4), and that is recorded here.
- The vault timeout setting is called "Session timeout" in this build.
- IDOR freezes the measured statuses (GET 400, PUT 422, DELETE 400); the main assertion is that nothing of the other user comes back and nothing changes on the server, checked through the REST client.

## Counted run 1 (47613435246, head f48c178)

All failures are TEST BUG (selector or flow assumptions in my code). Evidence is in the failure folders of the four artifacts.

| Case                                            | Result | Label and cause                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P3-BW-SMOKE-001                                 | red    | TEST BUG: after Save the app shows "View login" (`PageTitleLabel`, `CloseButton`), not the vault list; the flow waited for the vault title (60 s). Live: Back dismisses the autofill prompt (log "autofill prompt dismissed with Back"), the add form accepted name, username and password, Save ran.                                                                            |
| P3-BW-LOCK-001, LOCK-002, RACE-002 (double tap) | red    | TEST BUG: same Save landing.                                                                                                                                                                                                                                                                                                                                                     |
| P3-BW-LOCK-003 (both tests)                     | red    | TEST BUG: Lock is not text "Lock": the overflow menu rows are `FloatingOptionsItem` with content description "Lock" and "Sync" (page-source.xml of the failure folder). Lock is confirmed in the vault overflow, so the Immediately fallback is not needed.                                                                                                                      |
| P3-BW-RACE-002 (Save then force-stop)           | green  | One cipher after the force-stop (the Save had gone through); the app came back locked.                                                                                                                                                                                                                                                                                           |
| P3-BW-IDOR-001                                  | green  | GET 400, PUT {} 422, PUT with a full body 400, DELETE 400; no B data in the app page source, in the app data (root scan, zero hits) or in the refused answers; B unchanged.                                                                                                                                                                                                      |
| P3-BW-SESS-003                                  | red    | TEST BUG: while limited the app shows an alert "An error has occurred: This is not a recognized Bitwarden server. You may need to check with your provider or update your server." over the login screen, so the master password field is not displayed. The runner's grants: 9 x 400 then 429 (the burst is 10 per IP, confirmed). Recorded as observed behaviour, then pinned. |
| P3-BW-SESS-002                                  | red    | TEST BUG: the wrong code opens the same "An error has occurred" alert, which covers the code field; the next step must dismiss it first.                                                                                                                                                                                                                                         |
| P3-BW-RACE-001, P3-BW-SESS-001                  | red    | TEST BUG: with items the vault list shows a TYPES list (`LoginFilter`, "Login 1") and an "Introducing archive" card, not item rows, so waiting for the item name on the list timed out. The flow now opens the Login list.                                                                                                                                                       |

New live facts: the vault list is grouped by type once it has items; the name field of the item form is `LoginItemNameEntry` on the item view and the first EditText on the form; the item view shows `LoginCopyPasswordButton`, `LoginViewPasswordButton`, `EditItemButton`.

## Counted run 2 (47614461719, head cf06b56)

Green: P3-BW-SESS-003 (job p3-bw-l1-rate), P3-BW-IDOR-001, P3-BW-RACE-001 and P3-BW-RACE-002 (both tests) in their jobs. Red, all labelled:

| Case                                   | Label and cause                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P3-BW-SMOKE-001, P3-BW-LOCK-003 (both) | TEST BUG: the "Lock" overflow row is a `FloatingOptionsItem` View whose content description sits on a child View (dump: `View id=FloatingOptionsItem desc=''` then `View desc='Lock'`), so a selector on the row's own description matched nothing. The selector is now an xpath on the child.                                                                                                                                                                          |
| P3-BW-LOCK-001                         | ENVIRONMENT or TEST BUG (timing): `am kill` was called right after Home and the process was still not cached, so it was not killed. The kill is now repeated every 2 s until the process is gone, within 20 s.                                                                                                                                                                                                                                                          |
| P3-BW-LOCK-002                         | TEST BUG (timing): after Immediately the app still showed the Logins list. The source starts the lock job when the app is backgrounded (VaultLockManagerImpl.kt lines 640 to 655, delay 0), and androidx ProcessLifecycleOwner reports the background 700 ms after the last activity stops; the relaunch came sooner. A 3 s passage was added, and the spec now first checks that the chooser shows "Immediately. Session timeout". Not a product claim.                |
| P3-BW-SESS-002                         | ENVIRONMENT (my load on the IP): the right code's grant was answered 429. Vaultwarden allows 10 password grants per IP, then one per 60 s, and the job had spent them with runner logins (the log shows 11 grants in 90 s). Fix: runner sessions are logged in once per file and reused; the 429 also hit the cleanup login of SESS-001. Live: the wrong code gives the alert "An error has occurred: Invalid TOTP code! Server time: ... UTC IP: ..." and a 400 grant. |
| P3-BW-SESS-001                         | ENVIRONMENT: the cleanup login hit the same 429 (hook failure). Same fix.                                                                                                                                                                                                                                                                                                                                                                                               |

New live facts: the Logins list rows are `VaultItemCell` with `CipherNameLabel` and `CipherSubTitleLabel` (page "Logins", `CloseButton` desc "Back").

## Counted run 3 (47615338205, head 6f0a844)

The push before it (f80ac73) started no run: the PR conflicted with main (README), so GitHub created no pull_request run. Main (OpenTodo lane 1, 75295db) was merged by hand (README table taken from main, the Bitwarden row added), `npm run check` 235 tests green, then pushed as 6f0a844. This was a rule 35 slip on my side (I pushed before merging), without a counted run lost.

Green: P3-BW-IDOR-001, P3-BW-RACE-001, P3-BW-SESS-002, P3-BW-SESS-001 (job p3-bw-l1-server, 4 passing, 2 m 22 s), P3-BW-SESS-003 (job p3-bw-l1-rate, 1 m 40 s), P3-BW-LOCK-002 (Immediately locks after a 3 s passage, the 15 minute control stays unlocked), P3-BW-RACE-002 (both tests).

| Case                                  | Label and cause                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P3-BW-SMOKE-001                       | TEST BUG: every UI step passed (login, create, lock through the overflow, unlock, item listed). The server check expected `POST /api/ciphers`; the app sends `POST /api/ciphers/create` (handler `post_ciphers_create`, 200). Pinned to the real route.                                                                                                                                                                   |
| P3-BW-LOCK-001, LOCK-003 (first test) | ENVIRONMENT: `am kill` did not end the background process within 20 s in two runs (47614461719, 47615338205), although Home had run and LOCK-002 proves the app does go to the background. The lane now logs the process state, ends the process with SIGKILL as root (what the low-memory killer does) and records which method ended it. The oracle (unlock screen after process death, item name absent) is unchanged. |
| P3-BW-LOCK-003 (control)              | TEST BUG: the unlock field keeps what a failed attempt typed, so the correct password was appended to four wrong ones, counted as a 5th failure, and the app logged out (Vaultwarden log shows only `GET /api/config`, the landing screen). The field is cleared before every unlock. The counter logic itself matches the source (VaultLockManagerImpl.kt lines 336 to 352).                                             |

## Counted run 4 (47616338059, head f0000c3)

Green: P3-BW-SMOKE-001 (job p3-bw-smoke, with the real route `POST /api/ciphers/create` => 200 pinned), the server group (IDOR-001, RACE-001, SESS-002, SESS-001), SESS-003, and in the lock job LOCK-002, LOCK-003 control and RACE-002 (both tests).

Red: P3-BW-LOCK-001 and the first P3-BW-LOCK-003 test, both with "adb shell failed" in the process helper. Label: TEST BUG, and it corrects the run 2 and 3 labels above. `pidof` exits 1 when the process does not exist and adb passes that exit code on, so my `isAlive` caught the error and (fail safe) answered "alive". `am kill` may have worked in runs 2 and 3; the "ENVIRONMENT: am kill did not end the process" label was wrong, and the SIGKILL fallback was entered for no proven reason. `isAlive` and the pid read now use `pidof ... || true`. The SIGKILL fallback stays as a bounded fallback and logs when it is used. The process state lines it logged (`curProcState=19` cached for most records) prove nothing about the Bitwarden process, because the grep was not limited to its record.

Stop-loss note (section 6): LOCK-001 and LOCK-003 (first test) have been red in four counted runs, each with a different, evidenced test-code cause (save landing, lock selector, process helper twice). That is past the "at most 2 reds, a 3rd only with a proven root cause" rule. Counted run 5 is the last for lane 1. If either is red there, it becomes PARTIAL (D13) with this evidence.

## Counted run 5 (47617228417, head f907055): all ten cases green

| Case            | Job             | Result                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P3-BW-SMOKE-001 | p3-bw-smoke     | green (1 passing, 52 s): spike assertions, create item, lock, unlock, item listed; one `POST /api/ciphers/create` => 200; REST shows one cipher with the sentinel name, with a cipher key                                                                                                                                                                                                                |
| P3-BW-LOCK-001  | p3-bw-l1-lock   | green: the unlock screen after a background kill and after a force-stop, item name absent before unlock, present after                                                                                                                                                                                                                                                                                   |
| P3-BW-LOCK-002  | p3-bw-l1-lock   | green: default 15 minutes stays unlocked (control), Immediately locks after a 3 s passage                                                                                                                                                                                                                                                                                                                |
| P3-BW-LOCK-003  | p3-bw-l1-lock   | green (2 tests): 4 wrong attempts, process death, a 5th wrong attempt logs out and no token request reaches the server; control: a correct unlock after 4 wrong attempts resets the count                                                                                                                                                                                                                |
| P3-BW-RACE-002  | p3-bw-l1-lock   | green (2 tests): double Save gives exactly one cipher; Save then force-stop gives at most one and the app returns locked                                                                                                                                                                                                                                                                                 |
| P3-BW-IDOR-001  | p3-bw-l1-server | green: GET 400, PUT {} 422, PUT with a full body 400, DELETE 400; nothing of B in the app page source, in the app data (root scan, zero hits in both directories) or in the refused answers; B unchanged                                                                                                                                                                                                 |
| P3-BW-RACE-001  | p3-bw-l1-server | green: the server keeps the runner's name, the app's stale update is refused (400), exactly one cipher                                                                                                                                                                                                                                                                                                   |
| P3-BW-SESS-002  | p3-bw-l1-server | green: a wrong code gives a 400 and the alert "An error has occurred: Invalid TOTP code! Server time: ... UTC IP: ...", the right code reaches the vault (grants 400 then 200), the replay is refused and the log shows "has already been used"                                                                                                                                                          |
| P3-BW-SESS-001  | p3-bw-l1-server | green (runs last): after a security-stamp reset the pre-revoke token gets 401, the app's next sync gets 401 and the app shows the signed-out landing (email field, "Log in to Bitwarden"), item name gone from the page source                                                                                                                                                                           |
| P3-BW-SESS-003  | p3-bw-l1-rate   | green: the runner's 14 wrong grants answer 9 x 400 then 429; the app's single tap gets one token request answered 429 and shows "An error has occurred: This is not a recognized Bitwarden server. You may need to check with your provider or update your server." (observed, pinned; the message is odd for a rate limit and is listed under found, not fixed); after 70 s the login reaches the vault |

`am kill` worked once `isAlive` was fixed: the log of run 47617228417 holds no "am kill did not end" line, so the SIGKILL fallback was not used.

## Margins (rule 11)

| Job             | Emulator step (cap 22 min = 1320 s) | Job time (timeout 57 min) | Step caps                              | wdio time (cap 840 s)                    |
| --------------- | ----------------------------------- | ------------------------- | -------------------------------------- | ---------------------------------------- |
| p3-bw-smoke     | 129 s                               | 169 s                     | 1+1+3+1+5+5+22+3+1+2+2 = 46, margin 11 | 52 s                                     |
| p3-bw-l1-lock   | 460 s                               | 509 s                     | 46, margin 11                          | 378 s (6 tests)                          |
| p3-bw-l1-server | 239 s                               | 287 s                     | 46, margin 11                          | 149 s (4 tests)                          |
| p3-bw-l1-rate   | 189 s                               | 231 s                     | 46, margin 11                          | 103 s (includes the 70 s refill passage) |

The worst measured emulator step is 460 s, so at least 14 minutes remain under the 22 minute cap; no timeout or cap was raised. The reporter prints no per-test time; the whole wdio run of the busiest file (lock, six tests) took 378 s, far under the 840 s command cap, so no single test came near the 660 s mocha timeout. Time passages with their sources: 3 s after Home for the lock job (androidx ProcessLifecycleOwner 700 ms), 70 s refill in SESS-003 (LOGIN_RATELIMIT_SECONDS=60 default, Vaultwarden .env.template lines 480 to 483), the TOTP step wait (RFC 6238, at most 30 s), and 5 to 10 s settles for server answers.

## Frozen markers and their dumps

Seen in dumps: the type chooser rows `AlertSelectionOption` (discovery run 47577930959, 011); the settings entries, Account security (`VaultTimeoutChooser`, `VaultTimeoutActionChooser`) and the Session timeout dialog rows `AlertRadioButtonOption` / `AlertRadioButtonOptionName` (023 to 025); Other (`SyncNowButton`, `ClearClipboardChooser`, `AllowScreenCaptureSwitch`, 033); the two-step screen (048, 049) and its code field as the only EditText (run 47612133565); the "View login" screen with `CloseButton`, `LoginItemNameEntry`, `LoginUsernameEntry`, `LoginPasswordEntry`, `EditItemButton` (run 47613435246, smoke failure folder); the TYPES list with `LoginFilter` (p3-bw-l1-server-47613435246); the Logins list rows `VaultItemCell`, `CipherNameLabel`, `CipherSubTitleLabel` (p3-bw-l1-lock-47614461719); the overflow rows `FloatingOptionsItem` with a child View holding the description "Lock" (p3-bw-l1-lock-47614461719); the alert `AlertPopup`, `AlertTitleText`, `AlertContentText`, `AcceptAlertButton` (run 47613435246). Settled by a passing run: `SaveButton`, the first EditText as the item name field, `UnlockVaultButton`, `MasterPasswordEntry` on the unlock screen, `HeaderBarOptionsButton`. The "Bitwarden Autofill Service" dialog appears after choosing Login; Back dismisses it (the log line "autofill prompt dismissed with Back" is in every run), nothing was enabled. The vault list also shows an "Introducing archive" card that the lane leaves alone.

## Routes with source lines (Vaultwarden 1.37.5, checked)

`GET /api/ciphers` ciphers.rs 215; `GET /api/ciphers/<id>` 234; the app creates with `POST /api/ciphers/create` (the log's handler name is `post_ciphers_create`); the runner creates with `POST /api/ciphers` 384 (needs `encryptedFor` = the user id, line 270); `PUT /api/ciphers/<id>` 723, write check 742 to 743; stale copy refused 455 to 465; `DELETE /api/ciphers/<id>` 1602; `POST /api/accounts/security-stamp` accounts.rs 1084; `POST /api/accounts/delete` 1334; `POST /api/two-factor/get-authenticator` and `/api/two-factor/authenticator` two_factor/authenticator.rs 21 and 51. Bitwarden Android v2026.11.1-bwpm: lock timeout and counter VaultLockManagerImpl.kt 87, 267, 336 to 352, 596 to 655; the overflow Lock item VaultScreen.kt 245 to 253; the autofill prompt VaultAddEditScreen.kt 277 to 278 and 546 to 550. Upstream JVM tests read: VaultLockManagerTest.kt (46 tests, including the first-creation timeout action, the background timeout action and "unlockVault error when reaching the maximum number of invalid unlock attempts should log out the user", line 1520), VaultUnlockViewModelTest.kt (60 tests), TwoFactorLoginViewModelTest.kt (36 tests, code input and the Continue enable rule). They cover the rules; the device effects tested here (process death, the real screens, the server log) are beyond them.

## Decisions as applied

D1 (smoke promoted by `git mv`, job renamed to p3-bw-smoke, same caps), D2 (suites `bw-l1-lock`, `bw-l1-server`, `bw-l1-rate`, `P3_LANE: bitwarden` in each job, lane.ts untouched, proven by `lane-resolution.test.ts`), D3 to D7 and D9 as planned (own files, loaded harness adapters by path), D6 runtime users `p3bw-<run id>-<case>-<b or c>@p3.test` deleted in `after`, D8 groups as planned (SESS-001 last in its job, SESS-003 alone), D12 discovery job removed in its own commit (7bf1964), D13 no PARTIAL case, D16 left for the closeout. Not used: D10 and D11 (lane 2).

## Found, not fixed

- The 429 answer shows "This is not a recognized Bitwarden server" in the app: a message that does not name the rate limit. Observation only; whether it is a defect is the owner's call. Proposed title: `docs: file the bitwarden 429 message as an observation`.
- `package.json` description names only Element X and OpenTodo (shared file): `chore: update the package description`.
- Runner logins share the per-IP login limit with the app (burst 10, then one per 60 s): the specs reuse one runner session per file; a new case that logs in often must budget its grants.
- The two spike follow-ups (D16) wait for the closeout.

## Extra run 1 (47618099111, head 11c798a, docs only)

Green: p3-bw-smoke, p3-bw-l1-lock, p3-bw-l1-server. Red: p3-bw-l1-rate, P3-BW-SESS-003, "the app must send exactly one token request for one tap: 2 !== 1".

Label: TEST BUG (a window edge, not a retry loop, not a product bug). The Vaultwarden log of the job shows the runner's last grant (429) at 06:32:35.466 and exactly one app request (429) at 06:32:54.251, after the tap. The `docker logs --since` window of the test started at 06:32:35.5 but is not exact to the millisecond, so it still held the runner's last 429, and the count was 2. In runs 47614461719, 47615338205, 47616338059 and 47617228417 the count was 1 (the app took longer to start than the edge). Fix, on the branch but not pushed (a push after the 5 counted runs needs the owner's ruling): `linesSince` in `server-window.ts` keeps only the log lines whose own timestamp is at or after the window start, `logSince` in `support.ts` uses it for every spec, with a unit test. This makes the other windows (the no-token-request check of LOCK-003, the wrong-code no-grant check of SESS-002) exact too.

## Owner ruling on the window fix

The owner approved one more extra run (a budget exception) for the window fix, with these terms:

- `linesSince` keeps a line only when its own timestamp is strictly after the window start (to the millisecond). The unit test checks a line just before the start (excluded), a line exactly at the start (excluded) and a line just after it (included), and that a line without a timestamp is dropped.
- The fix changes every log window in the lane, so this extra run must show LOCK-003 (no token request while locked, 4 wrong attempts then a kill) and SESS-002 (no grant after a wrong code, grants 400 then 200, the replay refused) green as well as SESS-003. All four jobs must be green. If any is red, the lane stops and the cause is reported; no second fix is pushed.
- LOCK-001 and LOCK-003 stay on probation: if either is red in any owner re-run it becomes PARTIAL with the cause, and there is no further fix attempt in lane 1.
- The 429 message pin and the `package.json` description stay as backlog items; no fix in this PR.

## Closeout notes (for the Bitwarden closeout report)

- Wrong labels corrected: in counted runs 2 and 3, LOCK-001 and LOCK-003 were labelled "ENVIRONMENT: am kill did not end the process". That was a TEST BUG: `pidof` exits 1 for "no such process", adb passes the code on, and `isAlive` (fail safe) read the error as "alive". `am kill` works; the SIGKILL fallback was not needed.
- Rule 35 slip: commit f80ac73 was pushed before merging main; the PR conflicted on the README, so GitHub started no run and no budget was lost. Main was merged by hand (6f0a844).
- The `isAlive` and `pidof` bug above (fixed in "fix(bitwarden): treat a missing pid as a dead process").
- Stop-loss: LOCK-001 and the first LOCK-003 test were red in four counted runs with four different test-code causes; kept on probation (above).
- The footer on PRs #14 and #16 came back after each edit; the owner strips it.
- Four hook messages asked me to switch the commit identity to Claude/noreply and amend or rebase; declined, as the prompt says. These commits show as Unverified on GitHub.

## Owner re-runs (run 47620378483, head 9687579)

The window-fix run (extra, owner-approved) is run 47620378483, attempt 1: p3-bw-smoke, p3-bw-l1-lock, p3-bw-l1-server and p3-bw-l1-rate all green, with LOCK-003 and SESS-002 green on the exact-window code. The owner then re-ran it five times (attempts 2 to 6, read through the API): **5 of 5 green for every Bitwarden job, void none**.

| Attempt      | smoke | l1-lock | l1-server | l1-rate |
| ------------ | ----- | ------- | --------- | ------- |
| 1 (original) | 164 s | 530 s   | 299 s     | 254 s   |
| 2            | 187 s | 500 s   | 253 s     | 240 s   |
| 3            | 185 s | 528 s   | 243 s     | 224 s   |
| 4            | 185 s | 519 s   | 246 s     | 233 s   |
| 5            | 182 s | 496 s   | 237 s     | 231 s   |
| 6            | 181 s | 495 s   | 274 s     | 229 s   |

Job times (the longest is the lock job, 530 s of a 57 minute timeout). LOCK-001 and LOCK-003 passed in all five re-runs, so the probation is over without a PARTIAL. Green: run 47620378483, 5 of 5 owner re-runs on 9687579.
