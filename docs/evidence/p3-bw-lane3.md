# P3 Bitwarden lane 3: evidence

Plan: [docs/plans/2026-12-07-p3-bw-lane3.md](../plans/2026-12-07-p3-bw-lane3.md). Branch `feat/2026-12-07-p3-bw-lane3` (PR 28). Bitwarden Android 2026.11.1 (pinned, `apps/pins.json`), Vaultwarden 1.37.5 (harness v0.6.17), Android emulator API 34 x86_64. Every verdict below is read from the job logs (`✓`, `✖`, `failed as expected`, the `DefectGone` rule), not from a summary line.

## Heads and runs used for the counts

| Head      | Run         | What ran on it                                                                                                                                                                              |
| --------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `5f9f611` | 48072473755 | the permanent case jobs for SYNC-001, SYNC-002, LEAK-001, AUTOFILL, BACKUP; the discovery jobs for INTENT-001 (`disc-a`) and INTENT-002 (`disc-d`)                                          |
| `a7453e6` | 48078863132 | the permanent specs for INTENT-001 (red: two-step cleanup and the marker not yet added), INTENT-002, LEAK-001, LEAK-002 (red: the clip read was void), SYNC-001, SYNC-002, AUTOFILL, BACKUP |
| `3937745` | 48085030593 | the same jobs after the marker, the two-step cleanup and the clip-read fix                                                                                                                  |

Earlier runs on `3bb1498` (run 47756715038) are listed in the history below; they are not counted in the table, because the table counts only the three heads above.

## Counted green runs per case (strict)

A counted run is one where the final spec logic for that case ran, and the case's rows were green or held by a marker (`failed as expected` with a labelled assertion). A red run, a skipped row or a run of a discovery spec is not counted.

| Case               | Verdict                                                                     | Counted runs (heads)                                    | Notes                                                                                                                            |
| ------------------ | --------------------------------------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| P3-BW-SYNC-001     | guard held (regression guard)                                               | 3: 5f9f611, a7453e6, 3937745                            | all green on the same spec                                                                                                       |
| P3-BW-SYNC-002     | guard held                                                                  | 3: 5f9f611, a7453e6, 3937745                            | 5f9f611 is the first run of the fixed alert and list wait                                                                        |
| P3-BW-LEAK-001     | PRODUCT BUG P3-BW-BUG-002 (marker on the three masked screens)              | 3: 5f9f611, a7453e6, 3937745                            | marker rows `failed as expected` in 3937745                                                                                      |
| P3-BW-AUTOFILL-001 | guard held (OBS-001)                                                        | 3: 5f9f611, a7453e6, 3937745                            | the lookalike test is green                                                                                                      |
| P3-BW-AUTOFILL-002 | PRODUCT BUG P3-BW-BUG-001 (marker on the claim test)                        | 3: 5f9f611, a7453e6, 3937745                            | marker row `failed as expected` in 3937745; the control is plain green                                                           |
| P3-BW-BACKUP-001   | guard held                                                                  | 3: 5f9f611, a7453e6, 3937745                            | static and dynamic rows green                                                                                                    |
| P3-BW-INTENT-001   | PRODUCT BUG candidate P3-BW-BUG-003 (marker on the attack)                  | 1: 3937745                                              | a7453e6 red (cleanup and the unmarked attack), not counted; the control and SSO rows are green in 3937745                        |
| P3-BW-LEAK-002     | P3-BW-BUG-004                                                               | kill (force-stop 0.5 s after the copy, read 12 s after) | `failed as expected`: a copied password stays on the clipboard after a force-stop inside the 10 s clear window                   | runs 48085030593 and 48090329244 |
| P3-BW-INTENT-002   | partial (selection not sent)                                                | 2: a7453e6, 3937745                                     | passwordless and save-login rows green; no 5f9f611 run of this spec (that job was discovery)                                     |
| P3-BW-LEAK-002     | kill row: marker BUG-004 (two valid observations: 48085030593, 48090329244) | 0 whole-case green                                      | 3937745 and ccd3b8e: seed and the four copy reads green (valid, with a focus change before each read); kill row red in both runs |

## Marker rows (expected failures, with their evidence)

| Case               | Marker        | Row (test)                                              | Labelled assertion (log, run 48085030593)                                                                                                                                | Evidence                         |
| ------------------ | ------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- |
| P3-BW-AUTOFILL-002 | P3-BW-BUG-001 | claim                                                   | `P3-BW-BUG-001: failed as expected`                                                                                                                                      | runs 47751228823 and 47753643445 |
| P3-BW-LEAK-001     | P3-BW-BUG-002 | unlock, item view, edit (three rows)                    | `failed as expected`: unlock node 18 `master:length`; item view node 33 masked without the password flag; edit node 32 `item-pw:length`, node 41 masked without the flag | runs 47753643445 and 47756715038 |
| P3-BW-INTENT-001   | P3-BW-BUG-003 | attack                                                  | `failed as expected`: 4 token requests (400,400,400,400), control 1                                                                                                      | runs 48072473755 and 48078863132 |
| P3-BW-LEAK-002     | P3-BW-BUG-004 | kill (force-stop 0.5 s after the copy, read 12 s after) | `failed as expected`: a copied password stays on the clipboard after a force-stop inside the 10 s clear window                                                           | runs 48085030593 and 48090329244 |

The three marker rows are `✓` in the log with their `failed as expected` line; none is a skip.

## Per-run results (current logic, 3937745, run 48085030593)

- `leak-001`: 4 passing. Marker rows as above; the revealed control shows the item password to the audit.
- `sync-001`: 2 passing (password change; KDF change). Device A unlocks with the old password (pinned), the first sync is 401, the item name is absent from the page and the data scan, the new password reaches the vault after a fresh login.
- `sync-002`: 2 passing. (a) the stale save is refused, X stays in the trash, the restore brings the original name back, the list agrees after one sync. (b) the save of a deleted item is refused with "Cipher doesn't exist", X is not recreated, the app stays alive.
- `autofill`: 3 + 2 passing; `autofill-002` claim row `failed as expected` (BUG-001).
- `backup`: 2 passing (static: both rule files exclude all nine domains in every section; dynamic: the control is in the dataset, Bitwarden is not, its backupnow is refused).
- `intent-001`: 3 passing. Control: one token request (400), empty field. Attack: `failed as expected` (BUG-003). SSO control: one token request.
- `intent-002`: 3 passing (passwordless and save-login oracles hold; the selection shape is PARTIAL, see below).
- `leak-002`: seed row and the copy rows green. The clip reads are valid: each copy's clip is `sensitive=true`, and 12 s later the clipboard is empty (`no-clip`). The kill row is red: 12 s after the force-stop the clip is still `sensitive=true`.

## Observations and what they are not

- **Clipboard after a force-stop (P3-BW-LEAK-002, kill row): P3-BW-BUG-004.** Two valid observations: run 48085030593 (head `3937745`) and run 48090329244 (head `ccd3b8e`). A copied password stays on the clipboard, with its sensitive flag, 12 s after a force-stop inside the 10 s window. Marker on the kill row only; the normal-run rows are green. The cause is not established (no WorkManager dump).
- **Token requests after early callbacks (P3-BW-INTENT-001).** Four token requests against one in the control, in two runs, and the app's own alert "TOTP code is not a number" in run 48072473755. The request bodies are not observable from the harness, so the finding says "replay not proven".
- **Selection parcel (P3-BW-INTENT-002).** Recorded, not asserted. The selection parcel names `AutofillSelectionData`, which the release APK does not contain (R8). The unmarshal of the nested Bundle then throws `ClassNotFoundException` inside the exported activity, and the process dies ("Bitwarden keeps stopping", `FATAL EXCEPTION`, run 48072473755). This is a candidate observation about nested parcel handling, not the case's selection oracle; the selection oracle stays PARTIAL.
- **Masked editable fields (P3-BW-LEAK-001).** The mask of an editable field has the length of the secret. The read-only item view's fixed 8-character mask does not. Which field nodes 32, 41 and 33 are is not settled by label.

## Corrections to the case list (from this lane's evidence)

- **AUTOFILL-001** was described as a plausible finding from a source reading (`StringExtensions.kt` maps `com.p3victim` to `p3victim.com`). On this build the lookalike package is not offered the web login in run 47753643445 (the guard held). The earlier apparent hit came from the androidapp control in the same vault. See OBS-001.
- **LEAK-001**: the case list's "masked states" rule has no hit on the item view's fixed mask. The length leaks on the editable fields. The earlier discovery's "TOTP length" hit was a coincidence of lengths (the 20-byte seed encoded to 32 characters, the same as the master password); the seed is 16 bytes now.
- **BACKUP-001**: the rule files are read through the APK's resource references (`@0x7f...`), because the release APK's file paths are obfuscated. The case list's file names do not exist in the APK.
- **INTENT-001**: the YubiKey replay was described as a replay into the TOTP login. What is observed is four token requests and an error alert. The replay is not proven (BUG-003).
- **INTENT-002**: the selection shape cannot be reproduced faithfully with the pinned release APK (see above).
- **SYNC-002**: the Save of a trashed item was described as possibly clearing the trash. The observed behaviour is refusal with the item still in the trash (run 48072473755, and the Vaultwarden source reading of `put_cipher`).

## History (earlier runs, not counted in the table)

- 47751228823 (discovery, `disc-b`): AUTOFILL-002 claim, first observation (BUG-001).
- 47753643445 (discovery, `disc-a`, `disc-e`): LEAK-001 audit rows (BUG-002); the BACKUP dynamic part passed, the static part failed on the obfuscated path.
- 47756715038 (`3bb1498`): LEAK-001 first spec run (red, the second observation of BUG-002); SYNC-002 red on the alert label (fixed in 5f9f611).
- 47753643445 and later: the AUTOFILL spec's first run.
