# P3 Bitwarden lane 1 evidence (running log)

Branch feat/2026-12-06-p3-bw-lane1, PR #16 (draft). PR 0 (CLAUDE.md, v0.6.17 and Vaultwarden) is draft PR #14, state open when this was written. Screenshots are blank (FLAG_SECURE): the page source, the Vaultwarden log and the runner's REST answers are the evidence.

## Runs

| Run         | Head    | Kind                         | Result                                                               | Notes     |
| ----------- | ------- | ---------------------------- | -------------------------------------------------------------------- | --------- |
| 47577930959 | 9622959 | discovery 1 of 1 (uncounted) | job green (continue-on-error, never asserts); 12 of 34 probes failed | see below |

Budget used: discovery 1 of 1, counted 0 of 5, void 0, extra 0.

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
