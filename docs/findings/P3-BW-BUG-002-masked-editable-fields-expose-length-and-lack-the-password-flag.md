# P3-BW-BUG-002: masked editable fields expose the secret's length, and some masked fields lack the password flag

- **Label:** PRODUCT BUG, proposed. Not reported upstream; the maintainer decides. Accessibility-tree evidence only, no screen content was read by a person.
- **Case:** `P3-BW-LEAK-001` (lane 3, plausible finding: "masked secrets stay masked in the accessibility tree").
- **Version:** Bitwarden Android 2026.11.1, the pinned APK (bw-android `9468d84039b8`). Android emulator API 34 x86_64.

## Oracle (from the case list, unchanged)

"Masked states: no node text, content-desc or hint contains the sentinel or its true length; password nodes carry `password=true`. Control (revealed) shows the sentinel, which proves the oracle sees secrets." The spec states the length rule as `exposesLength` in `src/mobile/bitwarden/mask-audit.ts`: a node exposes a secret's length when its text is only mask characters and is exactly as long as the secret.

## What was observed

| Run         | Job                                        | Screen                        | Node                                                        | Finding                                                                                     |
| ----------- | ------------------------------------------ | ----------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 47753643445 | `p3-bw-l3-disc-a` (discovery)              | unlock, master password typed | 18, `EditText`, `password=false`, text length 32, mask-only | `master:length` (and `totp:length`, a coincidence of lengths that the 16-byte seed removes) |
| 47753643445 | discovery                                  | edit screen                   | 32, `EditText`, `password=false`, text length 27, mask-only | `item-pw:length` (the item password is 27 characters)                                       |
| 47753643445 | discovery                                  | item view, masked             | 33, `EditText`, `password=false`, text length 8, mask-only  | no secret hit (a fixed 8-character mask), not flagged as a password node                    |
| 47756715038 | `p3-bw-l3-leak-001` (the case's first run) | unlock, edit, item view       | the same nodes                                              | red: the length hits and the unflagged masks above, named by screen and node index          |

- The sentinel values themselves never appear in any node's text, content-desc or hint, in either run. The leak is the length, by mask characters of exactly the secret's length.
- The revealed control shows the item password to the audit in both runs (`item-pw:text`), so the audit sees secrets and the masked results are not blind.
- Nodes 32 and 41 on the edit screen and node 33 on the item view are mask-only with `password=false`. Which field each one is (the item password, the hidden custom field or the TOTP seed) was not settled by label; the `label` recorded with each row is the nearest visible text before it.

## Source (pinned clone, read this round)

- `ui/src/main/kotlin/com/bitwarden/ui/platform/components/field/BitwardenPasswordField.kt` lines 165 to 176: the read-only mask uses a fixed run of 8 characters. That explains why the item view does not expose the length of a longer secret, and why the edit screen (an editable field, which shows the real mask length) does.
- The editable field's visual transformation is `ui/src/main/kotlin/com/bitwarden/ui/platform/components/util/BitwardenPasswordVisualTransformation.kt` (path as corrected in the phase 0 evidence). The case list notes that Compose may expose the raw text of an editable masked field to accessibility; the observed length is consistent with that, but the raw text itself was not observed.

## Reading and limits

- This is the accessibility tree of a Jetpack Compose text field. The mask characters are real text nodes, so a reader gets as many characters as the secret has. `FLAG_SECURE` (which blanks screenshots) does not hide the tree, as the case list says.
- The item view's fixed mask does not leak the length, and the audit records that as a protection observed, not a finding.
- Not checked: the hidden custom field and the TOTP seed as separate fields on each screen (their nodes are among the unflagged masks, not yet identified by label); whether a screen reader on a real device announces the mask characters as the length.

## Next

The known-bug marker (`expectDefect("P3-BW-BUG-002", ...)`) is added to the three masked-screen tests of `leak-001.spec.ts` (done in lane 3 round 6); the revealed-control test stays plain. The finding stays open until the maintainer decides its label.
