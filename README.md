# mobile-appium-wdio-suite

## Scaffold (P3 Lane 0)

Mobile suite for Element X Android, OpenTodo Android and Artefact on the Android emulator, with Appium 3.9.1 and WebdriverIO 10.2.0.
The three smokes (`P3-EX-SMOKE-001`, `P3-OT-SMOKE-001`, `P3-AF-SMOKE-001`) use the WebdriverIO test runner. CI runs the
OpenTodo and Artefact ones; the Element X one is kept in the repo and not run, because of a product bug. Their evidence is in
[docs/evidence/p3-spike-v2.md](docs/evidence/p3-spike-v2.md). An earlier Nextcloud and Joplin foundation smoke stays in
the repo.
The Bitwarden Android lane (against Vaultwarden over https) has one smoke, `P3-BW-SMOKE-001` (create a login item, lock, unlock), a lane 1 case list for lock, session, IDOR and race checks, and a lane 2 list for MASVS, network and accessibility. Its evidence is in
[docs/evidence/p3-bw-lane1.md](docs/evidence/p3-bw-lane1.md); the earlier feasibility spike is in [docs/evidence/p3-bw-spike.md](docs/evidence/p3-bw-spike.md).
The backend is the harness at `v0.6.17`. Working rules are in [CLAUDE.md](CLAUDE.md). The run guide is
[docs/running.md](docs/running.md). Live evidence and gate verdicts are in
[docs/evidence/lane0-spike.md](docs/evidence/lane0-spike.md).

## Pass table

A case is listed after two green CI runs of the same spec.

| Case | App | What passes | Green runs |
| ------------------------------------------------------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | --- |
| P3-OT-SMOKE-001 | OpenTodo v1.11.0 | Connect through the plain-http warning, sign in as the seeded owner, open Settings | 47493519940, 47494056503 |
| P3-OT-SMOKE-002 | OpenTodo v1.11.0 | Create a task in the app and find it once on the server | 47578157011 (attempts 1-6, 5-of-5 on d185412) |
| P3-OT-SMOKE-003 | OpenTodo v1.11.0 | A task seeded through REST appears in the app | 47578157011 (attempts 1-6, 5-of-5 on d185412) |
| P3-OT-MASVS-001 | OpenTodo v1.11.0 | Local data holds no password or token in plaintext | 47622089882 (5-of-5 whole-run re-runs, 1 void) |
| P3-OT-MASVS-003 | OpenTodo v1.11.0 | The log holds no password or token | 47622089882 (5-of-5 whole-run re-runs, 1 void) |
| P3-OT-FILE-001 | OpenTodo v1.11.0 | green (single URI only): `am` can send one URI extra, so the 100-image part is not covered; a hostile content URI is handled without a crash | 47622089882 (5-of-5 whole-run re-runs, 1 void) |
| P3-OT-NET-001 | OpenTodo v1.11.0 | Offline queue reaches the server once after restore | 47622089882 (5-of-5 whole-run re-runs, 1 void) |
| P3-OT-NET-002 | OpenTodo v1.11.0 | Server errors and cut connections leave the app usable | 47622089882 (5-of-5 whole-run re-runs, 1 void) |
| P3-OT-STATE-001 | OpenTodo v1.11.0 | expected defect P3-OT-BUG-2 (PRODUCT BUG, not reported upstream): the typed quick-add text is lost on rotation. Guards green: dialog open, no crash, no 5xx | runs 47615556303, 47616476964, 47617296948, 47618080559, 47622089882 |
| P3-OT-STATE-002 | OpenTodo v1.11.0 | An unsaved edit survives memory trim and process death, no half edit | 47622089882 (5-of-5 whole-run re-runs, 1 void) |
| P3-OT-RACE-001 | OpenTodo v1.11.0 | A held request reset by the proxy gives one task | 47622089882 (5-of-5 whole-run re-runs, 1 void) |
| P3-OT-RACE-002 | OpenTodo v1.11.0 | Two taps give one task | 47622089882 (5-of-5 whole-run re-runs, 1 void) |
| P3-OT-A11Y-001 | OpenTodo v1.11.0 | Every control has a name on Inbox, Today, Upcoming and the add dialog | 47622089882 (5-of-5 whole-run re-runs, 1 void) |
| P3-OT-A11Y-002 | OpenTodo v1.11.0 | green: no control under 24 dp without the WCAG 2.5.8 spacing exception, font scale 2.0 holds; 24 to 48 dp are observations ([P3-OT-OBS-1](docs/findings/P3-OT-OBS-1-opentodo-touch-targets.md)); P3-OT-BUG-1 withdrawn | 47622089882 (5-of-5 whole-run re-runs, 1 void) |
| P3-OT-A11Y-003 | OpenTodo v1.11.0 | Text contrast in light and dark themes | 47622089882 (5-of-5 whole-run re-runs, 1 void) |
| P3-OT-VIS-001 | OpenTodo v1.11.0 | Light theme screens match the committed baselines | 47622089882 (5-of-5 whole-run re-runs, 1 void) |
| P3-OT-VIS-002 | OpenTodo v1.11.0 | Dark theme screens match the committed baselines | 47622089882 (5-of-5 whole-run re-runs, 1 void) |
| P3-OT-MASVS-002 | OpenTodo v1.11.0 | partial: encryption setup, Next does not advance on the passphrase form (open question: product or test); runs 47616476964, 47617296948, 47618080559 | none |
| P3-OT-SESS-001 | OpenTodo v1.11.0 | Sign out everywhere ends the session, app open and in the background (IndexedDB log residue noted) | 47578157011 (attempts 1-6, 5-of-5 on d185412) |
| P3-OT-SESS-002 | OpenTodo v1.11.0 | A deactivated member's device shows the sign-in and its queued edit is lost | 47578157011 (attempts 1-6, 5-of-5 on d185412) |
| P3-OT-SESS-004 | OpenTodo v1.11.0 | An old session answers 401 after a password change | 47578157011 (attempts 1-6, 5-of-5 on d185412) |
| P3-OT-SESS-005 | OpenTodo v1.11.0 | Change server clears the data directory and the schedule | 47578157011 (attempts 1-6, 5-of-5 on d185412) |
| P3-OT-IDOR-001 | OpenTodo v1.11.0 | Another user's private project never reaches the device | 47578157011 (attempts 1-6, 5-of-5 on d185412) |
| P3-OT-IDOR-003 | OpenTodo v1.11.0 | green (REST half only); app-side link list not found, on BACKLOG. A revoked public link answers 404 | 47578157011 (attempts 1-6, 5-of-5 on d185412) |
| P3-OT-LINK-001 | OpenTodo v1.11.0 | A forged opentodo://sso link redeems nothing | 47578157011 (attempts 1-6, 5-of-5 on d185412) |
| P3-OT-LINK-002 | OpenTodo v1.11.0 | Dangerous link schemes in a note never open | 47578157011 (attempts 1-6, 5-of-5 on d185412) |
| P3-OT-SESS-003 | OpenTodo v1.11.0 | partial: the wipe oracle cannot tell a wipe from a kept copy (leveldb residue, cookie lost on a cold start); runs 47574727281, 47575841888, 47576652792 | none |
| P3-OT-IDOR-002 | OpenTodo v1.11.0 | partial: the Today row is not exposed in page-source; runs 47573901608, 47574727281, 47575841888 | none |
| P3-OT-INTENT-001 | OpenTodo v1.11.0 | guard held (lane 3, run 48071654796): wrong-token push dispatched with no alarm, notification or crash; non-exported receivers not dispatched; AlarmActivity refused. Positive control is a documented gap |
| P3-OT-BACKUP-001 | OpenTodo v1.11.0 | guard held (lane 3, run 48071654796): backup refused for OpenTodo, the control in the local transport; rules exclude the four domains in both sections |
| P3-OT-SYNC-002 | OpenTodo v1.11.0 | guard held in the discovery runs (app op about 57 s behind the server with the clock at +10, -10 and correct); the case job is in progress |
| P3-OT-SYNC-003 | OpenTodo v1.11.0 | guard held: stale If-Match refused 409 body_changed and the note unchanged (one red on 70cbade, a snapshot race, fixed by a stability wait; green on 3beefb7 with digest before == after and changed keys none) |
| P3-OT-LEAK-001 | OpenTodo v1.11.0 | RED as designed (lane 3): the sentinel stays in the IndexedDB leveldb log after sign out everywhere and a relaunch; one observation, a second is needed |
| P3-OT-SYNC-001 | OpenTodo v1.11.0 | in progress: the app's title edit did not reach the server in the discovery runs; not a pass |
| P3-OT-LEAK-002 | OpenTodo v1.11.0 | partial: the Recents pixel difference is recorded; the text is not isolated |
| P3-OT-NOTIF-001 | OpenTodo v1.11.0 | two counted green runs (plain account): reminders post on a locked phone with the permission allowed through the reminder route; urgent lock-screen title is the public 'Reminder' |
| P3-OT-MASVS-002 (encrypted variants: LEAK-001, NOTIF-001, LEAK-002) | OpenTodo v1.11.0 | in progress: the encrypted setup is not reached on this image yet |
| P3-AF-SMOKE-001 | Artefact v3.0.0-beta.11 | Open a generated PDF from the file list through the system picker and see it in the viewer | 47566034207 (6 green jobs on head 9053edc) |
| P3-AF-SMOKE-002 | Artefact v3.0.0-beta.11 | edit text in a DOCX, `Save as` DOCX, valid zip with the typed text, picked file unchanged | 47620614048 (5 of 5 owner re-runs on head 4c4c8e9) |
| P3-AF-FILE-001 | Artefact v3.0.0-beta.11 | 20 picker variants (4 formats) and 24 intent routes, no crash, source unchanged, pinned errors | 47620614048 (5 of 5 owner re-runs on head 4c4c8e9) |
| P3-AF-FILE-002 | Artefact v3.0.0-beta.11 | 5,000 pages and 8 MiB open; the 64 MiB DOCX is an expected failure of [P3-AF-BUG-001](docs/findings/P3-AF-BUG-001-docx-inflation-memory-kill.md) | 47620614048 (5 of 5 owner re-runs on head 4c4c8e9) |
| P3-AF-KILL-001 | Artefact v3.0.0-beta.11 | kill during `Export as PDF`; mid-write not proven (export about 30 ms); no invalid output left, source unchanged | 47620614048 (5 of 5 owner re-runs on head 4c4c8e9) |
| P3-AF-KILL-002 | Artefact v3.0.0-beta.11 | kill after leaving Draw, picked PDF unchanged, kept PDFs valid, file reopens | 47620614048 (5 of 5 owner re-runs on head 4c4c8e9) |
| P3-AF-STATE-001 | Artefact v3.0.0-beta.11 | text box keeps its text once after landscape and back | 47620614048 (5 of 5 owner re-runs on head 4c4c8e9) |
| P3-AF-STATE-002 | Artefact v3.0.0-beta.11 | after a system process death the app starts again, no corrupt file, source unchanged (no autosave is a design pin) | 47620614048 (5 of 5 owner re-runs on head 4c4c8e9) |
| P3-AF-RACE-001 | Artefact v3.0.0-beta.11 | a double tap on `Export as PDF` writes two files, an expected failure of [P3-AF-BUG-002](docs/findings/P3-AF-BUG-002-double-export-two-files.md) | 47620614048 (5 of 5 owner re-runs on head 4c4c8e9) |
| P3-AF-RACE-002 | Artefact v3.0.0-beta.11 | Quick Preview from DocumentsUI, Expand, Back, Close, Recents: the caller is restored, no crash | 47640904941, 47641853186, 47642927636 |
| P3-AF-MASVS-001 | Artefact v3.0.0-beta.11 | the exported set of the merged manifest is the 4 components of the allowlist; hostile extras do not crash any activity; lock clause not checked, no app lock at the pin | 47640904941, 47641853186, 47642927636 |
| P3-AF-MASVS-002 | Artefact v3.0.0-beta.11 | backup off, no working copy or plaintext left after the close; thumbnails recorded as [P3-AF-FIND-001](docs/findings/P3-AF-FIND-001-document-thumbnails-stay-in-cache.md) | 47640904941, 47642927636 (47641853186 red: a test race, fixed) |
| P3-AF-LOCK-001 | Artefact v3.0.0-beta.11 | **namedSkip**: no app lock at the pinned tag (added upstream 29 Nov 2026); [P3-AF-OBS-001](docs/findings/P3-AF-OBS-001-no-app-lock-and-no-recents-protection-at-the-pin.md); discovery run 47637318033 | none (skipped by name) |
| P3-AF-NET-001 | Artefact v3.0.0-beta.11 | no INTERNET, no inet group, no off-device socket in a session; [P3-AF-OBS-002](docs/findings/P3-AF-OBS-002-network-claims-and-the-apk.md) | 47640904941, 47641853186, 47642927636 |
| P3-AF-A11Y-001 | Artefact v3.0.0-beta.11 | every interactive node on four screens has a name, except the filed [P3-AF-BUG-003](docs/findings/P3-AF-BUG-003-controls-without-names-or-below-48-dp.md) entries | 47640904941, 47641853186, 47642927636 |
| P3-AF-A11Y-002 | Artefact v3.0.0-beta.11 | targets of at least 48 dp except the filed BUG-003 entries; font scale 2.0 keeps the actions on screen (320x640 confound) | targets 47640904941, 47641853186, 47642927636; font scale 2.0 47641853186, 47642927636 |
| P3-AF-PDFACT-001 | Artefact v3.0.0-beta.11 | link taps: `https` and `mailto` as controls; `tel`, `file`, `content`, `javascript`, `smb` and a 3000-character https link are expected failures of [P3-AF-BUG-004](docs/findings/P3-AF-BUG-004-pdf-link-taps-skip-the-scheme-allow-list.md) | 47693093698, 47699443484 (final tree 47701323764) |
| P3-AF-LEAK-001 | Artefact v3.0.0-beta.11 | plain print leaves no `out-*` (control); a protected print leaves an unlocked `out-*` copy in the cache, an expected failure of [P3-AF-BUG-005](docs/findings/P3-AF-BUG-005-print-leaves-an-unlocked-copy-in-cache.md) | 47699443484, 47701323764 |
| P3-AF-BACKUP-001 | Artefact v3.0.0-beta.11 | PROTECTED: the control package is backed up, Artefact is not (`backupnow`: "Backup is not allowed"); no data-extraction rules, filed as [P3-AF-FIND-002](docs/findings/P3-AF-FIND-002-no-data-extraction-rules.md) | 47693093698, 47699443484 |
| P3-BW-SMOKE-001 | Bitwarden 2026.11.1 | Log in to Vaultwarden, create a login item, lock, unlock, and see the item | 47620378483 (5 of 5 owner re-runs on 9687579) |
| P3-BW-LOCK-001 | Bitwarden 2026.11.1 | The lock survives a background kill and a force-stop | 47620378483 (5 of 5 owner re-runs on 9687579) |
| P3-BW-LOCK-002 | Bitwarden 2026.11.1 | The session timeout locks on background (Immediately), and not on the default | 47620378483 (5 of 5 owner re-runs on 9687579) |
| P3-BW-LOCK-003 | Bitwarden 2026.11.1 | The wrong-unlock counter survives process death and logs out on the 5th | 47620378483 (5 of 5 owner re-runs on 9687579) |
| P3-BW-SESS-001 | Bitwarden 2026.11.1 | A server-side security-stamp reset signs the app out | 47620378483 (5 of 5 owner re-runs on 9687579) |
| P3-BW-SESS-002 | Bitwarden 2026.11.1 | TOTP two-step: wrong code refused, right code accepted, replay refused | 47620378483 (5 of 5 owner re-runs on 9687579) |
| P3-BW-SESS-003 | Bitwarden 2026.11.1 | The login rate limit answers 429 with no retry loop, then recovers | 47620378483 (5 of 5 owner re-runs on 9687579) |
| P3-BW-IDOR-001 | Bitwarden 2026.11.1 | Another user's cipher never reaches the app or its data | 47620378483 (5 of 5 owner re-runs on 9687579) |
| P3-BW-RACE-001 | Bitwarden 2026.11.1 | A stale edit is refused and the server keeps the API version | 47620378483 (5 of 5 owner re-runs on 9687579) |
| P3-BW-RACE-002 | Bitwarden 2026.11.1 | Double Save and Save then kill never create two ciphers | 47620378483 (5 of 5 owner re-runs on 9687579) |
| P3-BW-MASVS-001 | Bitwarden 2026.11.1 | Exported surface equals the allowlist, backup is off, hostile intents leave the locked app locked | 47644013449 (5 of 5 owner re-runs on 2f92d29) | |
| P3-BW-MASVS-002 | Bitwarden 2026.11.1 | No plaintext of the item or the master password in the app data while locked | 47644013449 (5 of 5 owner re-runs on 2f92d29) | |
| P3-BW-MASVS-003 | Bitwarden 2026.11.1 | No master password, item password or token in logcat; the Appium log only in the typed lines | 47644013449 (5 of 5 owner re-runs on 2f92d29) | |
| P3-BW-MASVS-004 | Bitwarden 2026.11.1 | SECURE on every screen, dropped only with capture allowed, blank recents thumbnail | 47644013449 (5 of 5 owner re-runs on 2f92d29) | |
| P3-BW-MASVS-005 | Bitwarden 2026.11.1 | The copied password is cleared after the 10 second setting, kept with Never | 47644013449 (5 of 5 owner re-runs on 2f92d29) | |
| P3-BW-NET-001 | Bitwarden 2026.11.1 | Offline unlock shows the item; the offline edit is refused; one cipher after reconnect | 47644013449 (5 of 5 owner re-runs on 2f92d29) | |
| P3-BW-A11Y-001 | Bitwarden 2026.11.1 | Four screens: every interactive node has a name and a target of at least 48 dp | 47644013449 (5 of 5 owner re-runs on 2f92d29) | |
| P3-BW-SYNC-001 | Bitwarden 2026.11.1 | Password and KDF changed on another device: the old password unlocks locally, the first sync is 401, names gone, the new password works after a fresh login | 5f9f611, a7453e6, 3937745 (3 of 3 counted) |
| P3-BW-SYNC-002 | Bitwarden 2026.11.1 | An edit after a trash or delete elsewhere is refused; the trashed item stays trashed; nothing is recreated; the list agrees after one sync | 5f9f611, a7453e6, 3937745 (3 of 3 counted) |
| P3-BW-BACKUP-001 | Bitwarden 2026.11.1 | Backup rules exclude all nine domains in both sections; the control is in the local transport, Bitwarden is not | 5f9f611, a7453e6, 3937745 (3 of 3 counted) |
| P3-BW-AUTOFILL-001 | Bitwarden 2026.11.1 | A look-alike package is not offered the web-domain login; the app-link control is offered to its own package; OBS-001 | 5f9f611, a7453e6, 3937745 (3 of 3 counted) |
| P3-BW-AUTOFILL-002 | Bitwarden 2026.11.1 | expected failure of [P3-BW-BUG-001](docs/findings/P3-BW-BUG-001-autofill-offers-a-login-to-an-app-claiming-a-web-domain.md): a non-browser app claiming a web domain is offered the login; the control passes | 5f9f611, a7453e6, 3937745 (3 of 3 counted) |
| P3-BW-LEAK-001 | Bitwarden 2026.11.1 | expected failure of [P3-BW-BUG-002](docs/findings/P3-BW-BUG-002-masked-editable-fields-expose-length-and-lack-the-password-flag.md) on the three masked screens; the revealed control passes | 5f9f611, a7453e6, 3937745 (3 of 3 counted) |
| P3-BW-INTENT-001 | Bitwarden 2026.11.1 | expected failure of [P3-BW-BUG-003](docs/findings/P3-BW-BUG-003-extra-token-requests-after-early-callbacks.md) (unrequested non-numeric 2FA tokens after early callbacks; the request body and a valid replay are not observed); control and SSO control pass | 3937745 (1 of 1 counted; the a7453e6 run was red and is not counted) |
| P3-BW-INTENT-002 | Bitwarden 2026.11.1 | Passwordless and save-login shapes: no approve, no account change, no save. The selection with the release's class (ch0): the unlocked picker opens for the caller's domain; no save, no approve, no crash; the caller's result is not observable through the activity result (not asserted) | a7453e6, 3937745 (2 of 2 counted) |
| P3-BW-LEAK-002 | Bitwarden 2026.11.1 | PARTIAL: password, username, TOTP and note copies pass (clip flag at each copy, clipboard empty 12 s later); the hidden-field copy is NOT RUN; kill row is an expected failure of [P3-BW-BUG-004](docs/findings/P3-BW-BUG-004-copied-password-survives-force-stop-in-clear-window.md) (two valid observations) | 2 of 2 rows that ran (48093849216, 48101303491): copy rows green, kill row marker held; hidden field NOT RUN |
| P3-EX-SMOKE-001 | Element X v26.11.1 | blocked by PRODUCT BUG P3-EX-BUG-001; no pass is claimed | none |

Artefact lane 4 (PR 26). The evidence column names the observed runs and the counted runs.

| Case             | Pinned app              | Scope                                                                                                                                                                                                                                                                                      | Evidence                                                                                                |
| ---------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| P3-AF-LEAK-002   | Artefact v3.0.0-beta.11 | copied PDF text: copy allowed shows `Copy text` and the clip is read; copy disallowed shows no row; no `IS_SENSITIVE` is [P3-AF-FIND-003](docs/findings/P3-AF-FIND-003-copied-pdf-text-carries-no-sensitive-clip-flag.md) (observation); Read Aloud is a namedSkip                         | 47756981846, 48075571839 (green; counted runs 2 of 2: 48079625781, 48086004344)                         |
| P3-AF-INTENT-001 | Artefact v3.0.0-beta.11 | caller paths: inside files/ opens in place; the `..` and cache/ paths are copied and opened, an expected failure of [P3-AF-BUG-006](docs/findings/P3-AF-BUG-006-quick-preview-copies-and-opens-a-path-outside-its-folder.md); sanitised name; OS guard                                     | 47756981846, 48075571839 (green except the marked row; counted runs 2 of 2: 48079625781, 48086004344)   |
| P3-AF-PDFJS-001  | Artefact v3.0.0-beta.11 | document JavaScript: positive control, (b), (c), (d), (e) keep the process alive; (a) string doubling kills the app, an expected failure of [P3-AF-BUG-007](docs/findings/P3-AF-BUG-007-a-document-script-that-doubles-a-string-exhausts-memory-and-kills-the-app.md)                      | 47756981846 (pre and c green), 48070978337, 48075571839 (counted runs 2 of 2: 48079625781, 48086004344) |
| P3-AF-XXE-001    | Artefact v3.0.0-beta.11 | hostile DOCTYPE and entity files refused (back to home, no conversion, no sentinel); the 49 MiB part converts, an expected failure of [P3-AF-FIND-004](docs/findings/P3-AF-FIND-004-an-oversized-office-part-is-not-refused.md)                                                            | 47756981846, 48075571839 (counted runs 2 of 2: 48079625781, 48086004344)                                |
| P3-AF-ZIP-001    | Artefact v3.0.0-beta.11 | hostile zip structure in .docx: refused or converted with no extraction by zip-entry name                                                                                                                                                                                                  | 48075571839 (5 of 5 green; counted runs 2 of 2: 48079625781, 48086004344)                               |
| P3-AF-REDOS-001  | Artefact v3.0.0-beta.11 | OPML by Open with: the hostile outline and title files burn a core and do not finish, an expected failure of [P3-AF-BUG-008](docs/findings/P3-AF-BUG-008-hostile-opml-keeps-the-mind-map-parser-busy-for-minutes.md); the well-formed control completes; the 8 MiB file is refused at once | 47756981846 (disc-b), 48075571839 (counted runs 2 of 2: 48079625781, 48086004344)                       |

[P3-OT-BUG-2](docs/findings/P3-OT-BUG-2-opentodo-quick-add-text-lost-on-rotation.md): OpenTodo product bug, not reported upstream. P3-OT-BUG-1 is withdrawn.

[P3-EX-BUG-001](docs/findings/P3-EX-BUG-001-element-x-main-thread-hang-after-login.md): Element X's main thread hangs right after login.

Artefact lane 1 (evidence: [docs/evidence/p3-af-lane1.md](docs/evidence/p3-af-lane1.md), plan: [docs/plans/2026-12-06-p3-af-lane1.md](docs/plans/2026-12-06-p3-af-lane1.md)). These rows are green: "47620614048, 5 of 5 owner re-runs on 4c4c8e9". The two bug rows pass as expected failures of their findings. Findings:
[P3-AF-BUG-001](docs/findings/P3-AF-BUG-001-docx-inflation-memory-kill.md) (the app is killed for memory on a DOCX that inflates to 64 MiB) and
[P3-AF-BUG-002](docs/findings/P3-AF-BUG-002-double-export-two-files.md) (a double tap on `Export as PDF` writes two files).

Artefact lane 3 (evidence: [docs/evidence/p3-af-lane3.md](docs/evidence/p3-af-lane3.md), plan: [docs/plans/2026-12-06-p3-af-lane3.md](docs/plans/2026-12-06-p3-af-lane3.md)). The three case rows are counted runs: PDFACT-001 and BACKUP-001 on 47693093698 and 47699443484, LEAK-001 on 47699443484 and 47701323764. The two bug rows pass as expected failures of their findings. Findings:
[P3-AF-BUG-004](docs/findings/P3-AF-BUG-004-pdf-link-taps-skip-the-scheme-allow-list.md) (a PDF link outside the engine's allow-list is offered or started), [P3-AF-BUG-005](docs/findings/P3-AF-BUG-005-print-leaves-an-unlocked-copy-in-cache.md) (a protected print leaves an unlocked copy in the app's cache) and [P3-AF-FIND-002](docs/findings/P3-AF-FIND-002-no-data-extraction-rules.md) (hardening: no data-extraction rules; the app is not backed up).

Bitwarden lane 3 (evidence: [docs/evidence/p3-bw-lane3.md](docs/evidence/p3-bw-lane3.md), plan: [docs/plans/2026-12-07-p3-bw-lane3.md](docs/plans/2026-12-07-p3-bw-lane3.md)). The counts are strict: a run counts when the final logic of the case ran and every row was green or held by a marker. The heads are `5f9f611`, `a7453e6`, `3937745`, `ccd3b8e` and `6324790` (runs 48072473755, 48078863132, 48085030593, 48090329244 and 48093849216). The known-bug rows are expected failures with their labelled assertions, not skips: [P3-BW-BUG-001](docs/findings/P3-BW-BUG-001-autofill-offers-a-login-to-an-app-claiming-a-web-domain.md), [P3-BW-BUG-002](docs/findings/P3-BW-BUG-002-masked-editable-fields-expose-length-and-lack-the-password-flag.md) and [P3-BW-BUG-003](docs/findings/P3-BW-BUG-003-extra-token-requests-after-early-callbacks.md). The look-alike result is an observation: [P3-BW-OBS-001](docs/findings/P3-BW-OBS-001-lookalike-package-is-not-offered-the-web-login.md). The clipboard kill row is an expected failure of [P3-BW-BUG-004](docs/findings/P3-BW-BUG-004-copied-password-survives-force-stop-in-clear-window.md) (two valid observations), after two valid observations; the kill row is held by its marker from run 48093849216, and that run is its first counted run.

## History

An earlier Nextcloud and Joplin offline-sync lane was retired; its code stays in git history.
