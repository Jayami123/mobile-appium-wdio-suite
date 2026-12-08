# P3 Bitwarden lane 3: evidence

Plan: [docs/plans/2026-12-07-p3-bw-lane3.md](../plans/2026-12-07-p3-bw-lane3.md). Branch `feat/2026-12-07-p3-bw-lane3` (PR 28). Bitwarden Android 2026.11.1 (pinned, `apps/pins.json`), Vaultwarden 1.37.5 (harness v0.6.17), Android emulator API 34 x86_64. Every verdict below is read from the job logs (`✓`, `✖`, `failed as expected`, the `DefectGone` rule), not from a summary line.

## Heads and runs used for the counts

| Head      | Run         | What ran on it                                                                                                                                                                              |
| --------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `5f9f611` | 48072473755 | the permanent case jobs for SYNC-001, SYNC-002, LEAK-001, AUTOFILL, BACKUP; the discovery jobs for INTENT-001 (`disc-a`) and INTENT-002 (`disc-d`)                                          |
| `a7453e6` | 48078863132 | the permanent specs for INTENT-001 (red: two-step cleanup and the marker not yet added), INTENT-002, LEAK-001, LEAK-002 (red: the clip read was void), SYNC-001, SYNC-002, AUTOFILL, BACKUP |
| `3937745` | 48085030593 | the same jobs after the marker, the two-step cleanup and the clip-read fix (LEAK-002 red: kill row, before its marker)                                                                      |
| `ccd3b8e` | 48090329244 | the same eight jobs; LEAK-002 red on the kill row (second observation of BUG-004, before its marker)                                                                                        |
| `6324790` | 48093849216 | the same eight jobs with the kill row marked `P3-BW-BUG-004`; every job green, every marker row `failed as expected`                                                                        |
| `8852fd1` | 48101303491 | the same eight jobs as `6324790`; the only change is docs (the PARTIAL wording for LEAK-002); all green, marker rows `failed as expected`, one `NOT RUN` skip (hidden field)                |
| `b183ad5` | 48104743027 | the same eight jobs as `8852fd1` (docs only: the PARTIAL wording); all green, marker rows `failed as expected`, one `NOT RUN` skip (hidden field, leak-002)                                 |

Earlier runs on `3bb1498` (run 47756715038) are listed in the history below; they are not counted in the table.

## Counted green runs per case (strict)

A counted run is one where the final spec logic for that case ran, and every row of the case was green or held by a marker (`failed as expected` with a labelled assertion), with no skip and no `DefectGone`. A red run, a discovery run, or a run of a spec before its final logic is not counted. The job conclusion of each run was read from the GitHub Actions API; the marker lines were read from the job logs.

| Case               | Verdict                                                                         | Counted runs         | Runs counted (run, head)                                                                                                                                                      | Notes                                                                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P3-BW-SYNC-001     | guard held (regression guard)                                                   | 7                    | 48072473755 (`5f9f611`), 48078863132 (`a7453e6`), 48085030593 (`3937745`), 48090329244 (`ccd3b8e`), 48093849216 (`6324790`), 48101303491 (`8852fd1`), 48104743027 (`b183ad5`) | green on the same spec in every run                                                                                                                                    |
| P3-BW-SYNC-002     | guard held                                                                      | 7                    | the same five runs, 48101303491 (`8852fd1`), 48104743027 (`b183ad5`)                                                                                                          | `5f9f611` is the first run of the fixed alert and list wait                                                                                                            |
| P3-BW-LEAK-001     | PRODUCT BUG P3-BW-BUG-002 (marker on the three masked screens)                  | 7                    | the same five runs, 48101303491 (`8852fd1`), 48104743027 (`b183ad5`)                                                                                                          | the three marker rows are `failed as expected` in 48093849216                                                                                                          |
| P3-BW-AUTOFILL-001 | guard held (OBS-001)                                                            | 7                    | the same five runs, 48101303491 (`8852fd1`), 48104743027 (`b183ad5`)                                                                                                          | the look-alike test is green in every run                                                                                                                              |
| P3-BW-AUTOFILL-002 | PRODUCT BUG P3-BW-BUG-001 (marker on the claim test)                            | 7                    | the same five runs, 48101303491 (`8852fd1`), 48104743027 (`b183ad5`)                                                                                                          | the marker row is `failed as expected` in 48093849216; the control is plain green                                                                                      |
| P3-BW-BACKUP-001   | guard held                                                                      | 7                    | the same five runs, 48101303491 (`8852fd1`), 48104743027 (`b183ad5`)                                                                                                          | static and dynamic rows green                                                                                                                                          |
| P3-BW-INTENT-001   | PRODUCT BUG candidate P3-BW-BUG-003 (marker on the attack)                      | 5                    | 48085030593 (`3937745`), 48090329244 (`ccd3b8e`), 48093849216 (`6324790`), 48101303491 (`8852fd1`), 48104743027 (`b183ad5`)                                                   | 48072473755 was discovery, and 48078863132 was red (two-step cleanup, unmarked attack); neither is counted                                                             |
| P3-BW-INTENT-002   | partial (selection not asserted)                                                | 6                    | 48078863132 (`a7453e6`), 48085030593 (`3937745`), 48090329244 (`ccd3b8e`), 48093849216 (`6324790`), 48101303491 (`8852fd1`), 48104743027 (`b183ad5`)                          | passwordless and save-login rows green; the selection shape is recorded as PARTIAL, not asserted                                                                       |
| P3-BW-LEAK-002     | PARTIAL: PRODUCT BUG P3-BW-BUG-004 (kill row marker); hidden-field copy NOT RUN | 3 of 3 rows that ran | 48093849216 (`6324790`), 48101303491 (`8852fd1`), 48104743027 (`b183ad5`)                                                                                                     | the password, username, TOTP and note copy rows pass; the hidden field is not run (see caveat). 48085030593 and 48090329244 were red on the kill row before its marker |

Caveat on LEAK-002 (PARTIAL): in 48093849216 and 48101303491 the hidden-field copy row logs `NOT RUN` ("no single dump-proven copy control on the item view"). The case is PARTIAL for that field, and the skip is logged with its reason, not dropped. The counted rows are the password, username, TOTP and note copies (clip flag `sensitive=true` at each copy, clipboard empty 12 s later) and the kill row (BUG-004 marker). No full pass is claimed for LEAK-002. The count is 2 of 2 for the rows that ran. The hidden field is an open item in BACKLOG.

Spec changes between the counted heads (checked with `git diff --stat`): after `3937745` the only lane 3 changes are the LEAK-002 marker (`ccd3b8e` to `6324790`), and the shared `support.ts` helpers that only LEAK-002 (`readClipFromFixture`) and INTENT-001 (`deleteDisposable` with a TOTP code) call. The other cases' code paths did not change after `a7453e6`. The counts on `5f9f611` are carried from the earlier round's table.

## Marker rows (expected failures, with their evidence)

| Case               | Marker        | Row (test)                                              | Labelled assertion (log, run 48093849216)                                                                                                                                | Evidence                                      |
| ------------------ | ------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------- |
| P3-BW-AUTOFILL-002 | P3-BW-BUG-001 | claim                                                   | `P3-BW-BUG-001: failed as expected` (org.other.phish offered the p3victim.com login)                                                                                     | runs 47751228823 and 47753643445; 48093849216 |
| P3-BW-LEAK-001     | P3-BW-BUG-002 | unlock, item view, edit (three rows)                    | `failed as expected`: unlock node 18 `master:length`; item view node 33 masked without the password flag; edit node 32 `item-pw:length`, node 41 masked without the flag | runs 47753643445 and 47756715038; 48093849216 |
| P3-BW-INTENT-001   | P3-BW-BUG-003 | attack                                                  | `failed as expected`: 4 token requests (400,400,400,400), control 1                                                                                                      | runs 48072473755 and 48078863132; 48093849216 |
| P3-BW-LEAK-002     | P3-BW-BUG-004 | kill (force-stop 0.5 s after the copy, read 12 s after) | `failed as expected`: a copied password stays on the clipboard after a force-stop inside the 10 s clear window (sensitive flag stays too)                                | runs 48085030593 and 48090329244; 48093849216 |

Each marker row is `✓` in the log with its `failed as expected` line. None is a skip, and no `DefectGone` line appears in any lane 3 job log of 48093849216.

## Per-run results (runs 48093849216 and 48101303491)

All eight lane 3 jobs concluded `success` in both runs (48093849216 on `6324790`, 48101303491 on `8852fd1`). Marker rows `failed as expected`; no DefectGone line; one `NOT RUN` skip (hidden field, leak-002).

- `leak-001`: 4 passing. Three marker rows `failed as expected` (BUG-002); the revealed control shows the item password to the audit.
- `sync-001`: 2 passing (password change; KDF change).
- `sync-002`: 2 passing. (a) the stale save is refused, X stays in the trash, the restore brings the original name back. (b) the save of a deleted item is refused, X is not recreated, the app stays alive.
- `autofill`: 3 + 2 passing; the claim row is `failed as expected` (BUG-001).
- `backup`: 2 passing (static: both rule files exclude all nine domains in every section; dynamic: the control is in the local transport, Bitwarden is not, its backupnow is refused).
- `intent-001`: 3 passing. Control: one token request (400), empty field. Attack: `failed as expected` (BUG-003). SSO control: no replay.
- `intent-002`: 3 passing (passwordless and save-login oracles hold; the selection shape is PARTIAL, not sent).
- `leak-002`: 3 passing (seed; copy rows for password, username, TOTP and note, each `sensitive=true` at the copy and no-clip 12 s later; the kill run, `failed as expected` BUG-004). Hidden-field row `NOT RUN`: PARTIAL.

## Observations and what they are not

- **Clipboard after a force-stop (P3-BW-LEAK-002, kill row): P3-BW-BUG-004.** Two valid observations before the marker, run 48085030593 (head `3937745`) and run 48090329244 (head `ccd3b8e`). The marker run 48093849216 (head `6324790`) shows the same row `failed as expected`. A copied password stays on the clipboard, with its sensitive flag, 12 s after a force-stop inside the 10 s window. The marker is on the kill row only; the normal-run rows are green. The claim is limited to a force-stop inside the window. Nothing is claimed about a normal exit. The cause is not established (no WorkManager dump).
- **Unrequested non-numeric 2FA tokens after early callbacks (P3-BW-INTENT-001, BUG-003).** The attack typed no code. The server refused three token requests with "TOTP code is not a number" (non-numeric 2FA tokens), and the app shows the alert of the same text, in each of runs 48085030593, 48090329244, 48093849216, 48101303491 and 48104743027 (Vaultwarden container log, `docker logs` read by the spec: the first attack request has "2FA token not provided", then three "TOTP code is not a number"). The control and the SSO control have no such refusal. The two-step field holds 13 characters after the attack in each run. This is consistent with the callback values being submitted as the 2FA code; it is not shown. Not observed: the request body (which callback produced which request) and whether a valid replay is accepted.
- **Selection parcel (P3-BW-INTENT-002).** Recorded, not asserted. The selection parcel names `AutofillSelectionData`, which the release APK does not contain (R8). The unmarshal of the nested Bundle then throws `ClassNotFoundException` inside the exported activity, and the process dies ("Bitwarden keeps stopping", `FATAL EXCEPTION`, run 48072473755). This is a candidate observation about nested parcel handling, not the case's selection oracle; the selection oracle stays PARTIAL.
- **Masked editable fields (P3-BW-LEAK-001).** The mask of an editable field has the length of the secret. The read-only item view's fixed 8-character mask does not. Which field nodes 32, 41 and 33 are is not settled by label.

## Corrections to the case list (from this lane's evidence)

- **AUTOFILL-001** was described as a plausible finding from a source reading (`StringExtensions.kt` maps `com.p3victim` to `p3victim.com`). On this build the lookalike package is not offered the web login in run 47753643445 (the guard held). The earlier apparent hit came from the androidapp control in the same vault. See OBS-001.
- **LEAK-001**: the case list's "masked states" rule has no hit on the item view's fixed mask. The length leaks on the editable fields. The earlier discovery's "TOTP length" hit was a coincidence of lengths (the 20-byte seed encoded to 32 characters, the same as the master password); the seed is 16 bytes now.
- **BACKUP-001**: the rule files are read through the APK's resource references (`@0x7f...`), because the release APK's file paths are obfuscated. The case list's file names do not exist in the APK.
- **INTENT-001**: the YubiKey replay was described as a replay into the TOTP login. What is observed is the unrequested non-numeric 2FA tokens and the alert, and the body is not observed (BUG-003).
- **INTENT-002**: the selection shape cannot be reproduced faithfully with the pinned release APK (see above).
- **SYNC-002**: the Save of a trashed item was described as possibly clearing the trash. The observed behaviour is refusal with the item still in the trash (run 48072473755, and the Vaultwarden source reading of `put_cipher`).

## History (earlier runs, not counted in the table)

- 47751228823 (discovery, `disc-b`): AUTOFILL-002 claim, first observation (BUG-001).
- 47753643445 (discovery, `disc-a`, `disc-e`): LEAK-001 audit rows (BUG-002); the BACKUP dynamic part passed, the static part failed on the obfuscated path.
- 47756715038 (`3bb1498`): LEAK-001 first spec run (red, the second observation of BUG-002); SYNC-002 red on the alert label (fixed in 5f9f611).
- 47753643445 and later: the AUTOFILL spec's first run.
