# P3 Artefact lane 1 (edit, hostile files, process death): evidence

Artefact v3.0.0-beta.11, official unmodified APK, Android emulator API 34 x86_64 in CI. Plan note:
[docs/plans/2026-12-06-p3-af-lane1.md](../plans/2026-12-06-p3-af-lane1.md). Artifacts expire 14 days after their run; the
excerpts here are what stays. No secret appears in this file.

## Runs

| Run         | Head      | Kind                          | Result                                                                                                          | Label                         | Note                                                                                                                                                                |
| ----------- | --------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 47577404859 | `43a0c55` | discovery (uncounted, 1 of 1) | check, p3-af-smoke, p3-ot-smoke, p3-bw-spike, p3-foundation-spike green; discovery d1, d2, d4, d5 green, d3 red | TEST BUG (discovery code, d3) | Five discovery suites on five runners. d3 failed at its last line: `pidof` exits non-zero when the app is gone and `adb` reports that as a failure. Findings below. |

## Budget

Discovery 1 of 1 used (a second only if the first died of an ENVIRONMENT or CI cause before it probed anything: it did not).
Counted 0 of 5 before the push that carries this text. Voids 0 (two is S5). Extra docs pushes 0 of 2.

## Checks

- `npm run check` before the first push: `# tests 212`, `# pass 212`, `# fail 0`, `# skipped 0`.
- actionlint 1.7.12 (downloaded from the release page): no findings on `.github/workflows/pr.yml`.

## Decisions applied

Defaults of the build prompt (D1 to D19), unchanged so far. Suites `af-l1-d1` to `af-l1-d5` are the temporary discovery
suites (one per runner, a matrix of one job, `continue-on-error`); `P3_LANE: artefact` in the emulator step decides the lane
(`src/mobile/artefact/lane-suites.test.ts`).

## Discovery findings (run 47577404859; artifacts `p3-af-l1-af-l1-d1` to `d5-47577404859`, 14 days)

Emulator API 34, 320x640 at 160 dpi, 5.7 GB free on /sdcard, `adb root` ok on attempt 1 in every suite. Each suite 2 to 6 minutes.

**Picker route, every format (d1, d2).** The route of the smoke works for any file name: the file is on the first Recent
screen of DocumentsUI, including a zero-byte file (listed as `0 B`) and a 64 MiB file. Click to viewer or error took about 3 s.
All 20 variants: process alive, no crash or ANR classified, source hash unchanged.

| Format | valid                                                                                   | truncated (50 %)                           | zero-byte | wrong type                  | oversized (64 MiB) |
| ------ | --------------------------------------------------------------------------------------- | ------------------------------------------ | --------- | --------------------------- | ------------------ |
| pdf    | viewer `Page 1 of 1`, tools Edit PDF, Comment, Highlight, Draw, Fill & Sign, More tools | **viewer opens** (the cut PDF is repaired) | error A   | DOCX bytes: document viewer | viewer             |
| docx   | viewer `Page 1 of 1`, entries Edit PDF, Read aloud, Export as PDF, Save as, Print       | error A                                    | error A   | PDF bytes: PDF viewer       | viewer             |
| xlsx   | viewer, title above `Sheet1`, entries Undo, Redo, Export as PDF, Save as, Print, Share  | error B                                    | error A   | PDF bytes: PDF viewer       | viewer (`Sheet1`)  |
| pptx   | viewer `Page 1 of 1`, entries Present, Read aloud, Export as PDF, Save as, Print        | error C                                    | error A   | PDF bytes: PDF viewer       | viewer             |

- Error A (text, in a transient window of its own, visible 3 s after the click): `the file is not a readable PDF: no readable page
tree or cross-reference data was found`. Error B: `We can't open '<name>': the file is not a valid zip package: invalid Zip archive:
Could not find EOCD`. Error C: `not a PPTX file: invalid Zip archive: Could not find EOCD`. Dumps `run/*-3s.xml` of d1 and d2.
- The app decides the type by content, not by the extension. A zero-byte `.docx` or `.xlsx` gets the PDF message.
- The viewer title is the file name without the extension, directly above `Page 1 of 1` or `Sheet1` (xlsx: `[78,36][192,55]` over
  `[78,55][110,69]`, the same geometry as the smoke marker).

**Intent routes (d5).** All 24 starts (valid and truncated of every format, explicit Quick Preview with `content://`, implicit
`content://` VIEW, explicit `file://`) end on the refusal screen `This one won't open`: `Artefact can't open this file any more...`
for `content://`, `open failed: EACCES (Permission denied)` for `file://`. Process alive, hash unchanged, no crash. The cause of the
refusal is not found (the `am start` caller cannot give the app a grant the app accepts, or an app rule); it applies to valid files
too, so it says nothing about parsing. Nothing is pinned beyond "refused".

**Big files (d3, second test).** A 5,000-page PDF (788,255 bytes) opened to `Page 1 of 5000` (screenshot
`run/004-d3b-03-pdf-5000-pages.png`). A DOCX of 228,783 bytes that inflates to 64 MiB: the app left the screen (the launcher was the
foreground package from the first sample, about 5.6 s) and its process was gone at the check. **No logcat was kept for it**
(my harness threw at the pid check before the dump), so the cause is unknown: PRODUCT BUG (SUSPECTED) only, not labelled. The
FILE-002 spec takes the log at once and a 16 MiB control.

**Picker navigation (d5, D12).** Not needed: Recent lists every file. For the record, `Show roots` (description) then `Downloads`
reaches the folder listing (`d5picker-picker-after-Downloads.json`). Added to the BACKLOG note only if a case needs it.

**Device facts (d5).** `am send-trim-memory` levels: `HIDDEN|RUNNING_MODERATE|BACKGROUND|RUNNING_LOW|MODERATE|RUNNING_CRITICAL|COMPLETE`;
rotation `accelerometer_rotation 1`, `user_rotation 0`; `font_scale` unset; `dumpsys package` saved (`d5-dumpsys-package.txt`) for lane 2.

**Editor and write-back (D5): NOT SETTLED by this run.** d3 and d4 looked for an edit control among the _clickable_ nodes, and
the Compose labels are not flagged clickable (`Edit PDF` is on screen but not in the clickable list), so the DOCX edit flow was
never entered; d4 tapped `Edit PDF` and `Comment` by name and a later step hit a strict-mode error with two `EditText` nodes. What
was seen: the PDF viewer's `Edit PDF` opens a bar with `Done`, `Edit PDF`, `Organize pages`, `Add text`, `Add image`; `Comment` first
asks `Your name on comments` (`Your name`, `Skip`, `Save`), then offers `Text comment` and `Voice comment`; the file timeline sampled
about every 140 ms (533 samples in 75 s) and showed the working copy appear under `files/Documents/<hash>/<name>` 3.3 s after the
open, the picked file unchanged, and no new MediaStore row (`d4-mediastore-diff.json`: only the placed file). No text was typed into
a DOCX, nothing was saved, and no kill point exists yet. The discovery budget (1, never a second for a code cause) is spent, so the
edit group (P3-AF-SMOKE-002, STATE-001, STATE-002, RACE-001, KILL-001, KILL-002) has no frozen route: see the stop report.

## Source reading (tag v3.0.0-beta.11, read-only clone, 6 Dec 2026)

- Three exported components, not the plan's five: `.MainActivity`, `.preview.QuickPreviewActivity`,
  `.widget.WidgetPickActivity` (`android/app/src/main/AndroidManifest.xml`). Lane 2 confirms against the installed APK.
- `DocumentFiles.writeBack` opens the source with `openOutputStream(uri, "wt")` and copies over it: truncate then write,
  not atomic (`engine/DocumentFiles.kt`). `AppViewModel.save` writes back only when the source is `content://` and
  `doc.writable`; `canWrite` is false for media documents, which is what the picker's Recent lists. So the picked file may
  never be written back. Unverified on the device; discovery d3 and d4 settle it.
- No app lock and no recents-screenshot code found at the tag (lane 2, LOCK-001).

## Found, not fixed

- Already known (F16): the 840 s cap versus the 22 minute step cap; the Downloads fallback for the picker route; the spike
  evidence correction; the foreground wait before a page-source dump; the smoke and the case specs duplicate the open route
  (`refactor: share the artefact open route between the smoke and the case specs`).
