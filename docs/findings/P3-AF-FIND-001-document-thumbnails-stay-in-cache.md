# P3-AF-FIND-001: a rendering of the document stays in the app's cache after it is closed

- **Kind:** FINDING (not a bug): recorded per plan v2 ("a finding is not a pass"). The case is `P3-AF-MASVS-002`, which stays green only if its plan oracle holds.
- **Version:** Artefact v3.0.0-beta.11, the pinned APK, Android emulator API 34 x86_64 (the CI image), read as root.

## What is left

Lane 2 discovery h1c (run 47637318033, `files-after-*.json`): while a PDF is open the app keeps its working copy `files/Documents/<hash>/<name>` (589 bytes), `cache/thumbs/<sha>.png` (2,824 bytes),
`files/recent.json` and `files/notes/notes.json`. After the edit is discarded and the viewer is left, the working copy is **gone**, but `cache/thumbs/<sha>.png` (a rendering of the document's first page,
kept for the Recent card), `files/recent.json` (the document's entry) and the notes file remain. After the app is closed and restarted a second thumbnail file appears.

## Reading

- The working copy, which the plan worried about, is removed when the viewer is left (`DocumentFiles.dropCopyIfReachable`, `engine/DocumentFiles.kt`, for a source the app can read again).
- The thumbnail is by design (docs/quick-preview.md and the Recent card), and it is a picture, not the document file; but it is a plaintext-equivalent copy of the page that outlives the close and
  is not encrypted. `allowBackup` is off (`flags=[ HAS_CODE ALLOW_CLEAR_USER_DATA ]`, no `ALLOW_BACKUP`), so it does not leave the device by backup.
- **Open question, not answered:** does a thumbnail survive the removal of the file from Recent? Discovery found no route to remove a Recent entry (the long-press target was not found), so
  that clause of the plan is reported as not checked in the case.
