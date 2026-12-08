# P3 Artefact lane 4: evidence

Running log of the lane 4 cases: document JavaScript, OPML mind maps, Office and zip containers, caller-chosen paths, copied PDF text. Plan: [2026-12-07-p3-af-lane4.md](../plans/2026-12-07-p3-af-lane4.md). Branch `feat/2026-12-07-p3-af-lane4` (PR #26 on `Jayami123/mobile-appium-wdio-suite`). Artefact v3.0.0-beta.11, the pinned APK, Android emulator API 34 x86_64.

**Status at writing: counted run 1 of 2 is 48079625781 (head b12bd7c, all 12 lane 4 and lane 3 jobs green). Counted run 2 of 2 is 48086004344 (head 3e7bbea), green in every job.** Every row below is either an observation (a discovery or a spec run that the maintainer read) or a marker that waits for counted runs. Per the lane rule, two counted green runs per case are needed after the known-bug markers are pushed: the next run must be green for every row to count as run 1 of 2.

## Runs

| Run         | Head    | What it ran                                                                                                                       | Result for lane 4                                                                                                                                                                                    |
| ----------- | ------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 47752750181 | 626240b | discovery jobs (`p3-af-l4-disc-a`, `-b`, `-c`, `-d`): intents, copy, OPML, office, PDF bombs                                      | observations only (no verdict); 8 MiB and PDF bombs partly in flight                                                                                                                                 |
| 47756981846 | ecdc982 | first spec run: `p3-af-l4-leak002`, `-intent`, `-office`, `-pdfjs-pre`, `-pdfjs-a`, `-pdfjs-c`, discovery `-disc-b` and `-disc-c` | green: leak002, pdfjs-pre, pdfjs-c, disc-b, disc-c; red: intent (b), pdfjs-a, office (zip rows and the 49 MiB row)                                                                                   |
| 48070978337 | 1d140e1 | `p3-af-l4-pdfjs-a` alone                                                                                                          | the app was killed (lowmemorykiller); the spec died on an adb exception; fixed in af6c2df (see below)                                                                                                |
| 48086004344 | 3e7bbea | all lane 4 and lane 3 jobs, docs-only change over b12bd7c                                                                         | **counted run 2 of 2**: green in every job                                                                                                                                                           |
| 48079625781 | b12bd7c | all lane 4 jobs, with the known-bug markers                                                                                       | **counted run 1 of 2**: green in every job; the marker rows show their labelled defect (see below)                                                                                                   |
| 48075571839 | af6c2df | all lane 4 jobs                                                                                                                   | red: redos-outline, redos-title (every size), office 49 MiB row; green: redos-control (4 of 4), intent, leak002, pdfjs-pre; pdfjs-a and pdfjs-c, and the rest of the office job, not read at writing |

Job `p3-af-l4-redos-control` of run 48075571839 is green (4 passing, 5 m 2 s). Its first run (47756981846) reported green while the control file was refused: the acceptance check counted the refusal screen's changed names as acceptance. That was a test weakness, found in review; the check now refuses any run that shows the refusal text (`redos-control.spec.ts`). The control must be read green again on the next run.

## Per-case state

| Case             | Verdict now                                                                                                                             | Rows                                                                           | Marker                                                                    | Evidence                                                                                                                                                                                 |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P3-AF-LEAK-002   | green in both runs; clip-flag OBSERVATION                                                                                               | (a) positive, (a) control, (b) namedSkip                                       | none (FIND-003 is a hardening observation, not asserted)                  | 47756981846, 48075571839; [FIND-003](../findings/P3-AF-FIND-003-copied-pdf-text-carries-no-sensitive-clip-flag.md)                                                                       |
| P3-AF-INTENT-001 | green except row (b); row (b) known bug                                                                                                 | (a) in place, (b) `..` and cache paths, (c) sanitised name, (c-long), OS guard | `P3-AF-BUG-006` on (b) only                                               | 47752750181, 47756981846, 48075571839; [BUG-006](../findings/P3-AF-BUG-006-quick-preview-copies-and-opens-a-path-outside-its-folder.md)                                                  |
| P3-AF-PDFJS-001  | positive control, (b), (d), (e) green; (c) regex green; (a) string doubling: known bug                                                  | positive control, (e), (d), (b), (c), (a)                                      | `P3-AF-BUG-007` on (a) only                                               | 47752750181 (disc-c), 47756981846 (pdfjs-a), 48070978337, 48075571839; [BUG-007](../findings/P3-AF-BUG-007-a-document-script-that-doubles-a-string-exhausts-memory-and-kills-the-app.md) |
| P3-AF-XXE-001    | control converts; external-entity, billion-laughs, depth-300 refused (green); 49 MiB row known bug                                      | control, 4 XML rows                                                            | `P3-AF-FIND-004` on the 49 MiB row                                        | 47756981846, 48075571839; [FIND-004](../findings/P3-AF-FIND-004-an-oversized-office-part-is-not-refused.md)                                                                              |
| P3-AF-ZIP-001    | control and the four zip rows green in 48075571839 (5 of 5, after the matcher fix); red in 47756981846 (the bookkeeping false positive) | control, 4 zip rows                                                            | none                                                                      | 47756981846 (red), 48075571839 (green)                                                                                                                                                   |
| P3-AF-REDOS-001  | red on every hostile size (outline and title), control green, 8 MiB guard green                                                         | outline 256k/512k/1m, title 256k/512k/1m, control 256k/512k/1m, 8 MiB guard    | `P3-AF-BUG-008` on the outline and title rows (both sizes, both variants) | 47756981846 (disc-b), 48075571839; [BUG-008](../findings/P3-AF-BUG-008-hostile-opml-keeps-the-mind-map-parser-busy-for-minutes.md)                                                       |

## What the runs showed, in short

- **Document JavaScript (PDFJS-001).** The positive control shows its alert, so a press that runs a script is visible (pdfjs-pre, 47756981846 and 48075571839). Variant (a), `s += s` forty times, killed the app: `lowmemorykiller: Kill 'com.chethan616.clearpdf' ... to free 3455440kB rss` (48070978337), and in discovery 47752750181 the same kill freed 3426268 kB. The app was alive when the harness' failure hook dumped its stacks, and killed about five seconds later; the adb shell calls of the spec failed while adbd itself had a page allocation failure (`adbd: page allocation failure: order:4`). The verdict is the kill. The spec now records it (see the commit `af6c2df`).
- **Preview of hostile OPML (REDOS-001).** The CPU signal works: the `DefaultDispatch` thread burns about 100 ticks a second for the whole window for every hostile size, both variants, both entry points (QuickPreview and MainActivity). The control of the same sizes completes in about 2 s (the first control of 47756981846 was refused: its key was parsed with the wrong offset and the file was empty; fixed in 872263e). The 8 MiB file is refused at once by the cap.
- **Oversized Office part (XXE-001, FIND-004).** The 49 MiB part in document, styles or numbering opens and exports (about 7.4 KB PDF, "Page 1 of 1"); the engine's cap reading (`Package::xml`, 48 MiB) says refused. The conversion is not refused; no data outside the document was read (the sentinel planted in the cache is absent).
- **Zip containers (ZIP-001).** The control's own bookkeeping (a thumbnail `cache/thumbs/<40 hex>.png` and `files/recent.json`) was reported as an unexpected write by the first spec: a TEST BUG, fixed by deriving the allowed set from the control (`src/mobile/artefact/office-writes.ts`, with unit tests). The zip rows are green in 48075571839 (5 of 5, no unexpected writes).
- **Copied PDF text (LEAK-002).** The copy works and the clip carries no `IS_SENSITIVE` extra: `clip length=14`, `clip extras=null`. Recorded as FIND-003 (hardening), not asserted.
- **Caller paths (INTENT-001).** A third-party app's `file://` send is refused in the sender (`FileUriExposedException`); the shell route (uid 2000) opens a file inside `files/` in place, and copies a `..` or `cache/` path into `files/Documents/<sha>/` (BUG-006).

## Known-bug markers and the rule for them

Each marker is a labelled assertion inside `expectDefect` (`src/mobile/artefact/known-bug.ts`). It turns into a failure (`DefectGone`) the day the product stops reproducing, so the marker is removed on purpose. Markers are added only after two observations:

- `P3-AF-BUG-006` (row (b)): observations 47752750181 (shell sends) and 47756981846 (spec red).
- `P3-AF-BUG-007` (variant (a)): observations 47752750181 (disc-c) and 47756981846 (pdfjs-a red), plus the kill of 48070978337.
- `P3-AF-BUG-008` (REDOS outline and title, all sizes): observations 47756981846 (disc-b) and 48075571839 (spec red); the control rows are green in both families.
- `P3-AF-FIND-004` (XXE 49 MiB row): observations 47752750181 (discovery, three variants) and 47756981846 (spec red), and 48075571839 (spec red again).

## Pending reads (at writing; superseded by counted run 1 above)

- `p3-af-l4-pdfjs-a` and `p3-af-l4-pdfjs-c` of run 48075571839 were still running: the verdict of (a) under the new verdict rules is not read yet; (c) is green in 47756981846.
- The `p3-af-l4-pdfjs-pre` positive control of 48075571839: green (its alert assertion ran).
- The `p3-af-l4-intent` and `p3-af-l4-leak002` jobs of 48075571839 are green.

## Corrections to the case list (from the evidence)

1. **INTENT-001 (c).** The case list says the copy lands in the share folder. It lands in `files/Documents/<sha>/` (`DocumentFiles.kt:39-42`); `cacheDir/share` is the outgoing folder.
2. **INTENT-001 (c).** "Length bounded" does not hold by the code: `safeName` has no length limit. A 5,000-character name fails at the file system's limit and creates no file (observed). The oracle is kept as a check of "no file outside files/cache, process alive", and the length rule is checked on the copies that exist.
3. **INTENT-001 (a) and (b).** A third-party app cannot send `file://` (`FileUriExposedException`), so these rows are reachable only through the shell (uid 2000) or a target below API 24. Stated in BUG-006.
4. **PDFJS-001 (e).** `app.launchURL` queues a request that reaches the link prompt; it does not start a VIEW by itself (`AppViewModel.kt:2181`, `:561-564`).
5. **PDFJS-001 "error shown rather than a hang".** Not asserted: the rows record the form-script errors and the alert text. The round data does not show whether (b) and (d) end in an error or a result. Only the no-hang part (alive, UI answers within 5 s, no ANR, under 600 MB) is asserted. The maintainer should decide whether to add the error assertion.
6. **REDOS-001 (8 MiB).** The mind-map path copies the file before the size check (`QuickPreviewActivity.kt:147-148`), so the copy is made before the refusal. The refusal itself is observed at once (no burn).
7. **XXE-001 "refused with an error".** The refused files show no error text on screen; the oracle is met as "no conversion, app back on the home screen".
8. **ZIP-001 "no new files under files/ or cache/".** The check as written cannot pass on the control, because the app copies every opened document into `files/Documents/<sha>/`. The allowed set is the document's own copy and the app's bookkeeping, derived from the control; the zip-entry names are checked separately.
9. **XXE-001 part (49 MiB).** The engine's reading (`Package::xml`, 48 MiB) says refused. The observed behaviour is conversion (FIND-004). The reading is not traced to the end: the Word route's reader is not confirmed.
10. **LEAK-002 (a).** The copy-disallowed control needs a PDF with the copy bit cleared: the app's own Set password tool cannot make one (it sets only an open password). The control is built by `src/fixtures/artefact-perms.ts` (RC4 128, empty user password), and its refusal is observed (no "Copy text" row).
11. **Manifest lines.** The exported attributes are at lines 44, 100 and 155 of `AndroidManifest.xml`; the case list's 43 and 152 are the name lines.

## Not done yet

- Save write-back for `P3-AF-INTENT-001` (a): no edit route with proven labels was chosen. Open backlog item.
- The Notes route for the OPML burn (placing the file under `files/notes/` and opening the Notes tab): not attempted, no proven label. Open backlog item.
- The 49 MiB exported PDF text against the control's text: the text extractor exists (`pdfText`), the comparison is not asserted.
- Read Aloud (LEAK-002 b): `namedSkip`, no TTS engine on this image (`docs/evidence/p3-x-phase0.md` sections b and d).
- Counted runs: none yet. The two counted green runs per case come after the markers are pushed.

## Counted run 1 of 2: 48079625781 (head b12bd7c)

Checked from the job logs (`jobsum.sh` per job id), not from the job status alone:

- `p3-af-l4-redos-outline` (147523879570) and `p3-af-l4-redos-title` (147523879237): every size is `failed as expected` for `P3-AF-BUG-008` ("the open must complete within 10 s; completion second undefined (not finished within 60 s)"), and the row passes.
- `p3-af-l4-pdfjs-a` (147529547543): `P3-AF-BUG-007: failed as expected` with the kill line in the verdict: `KILL EVIDENCE: lowmemorykiller: Kill 'com.chethan616.clearpdf' (2533) ... to free 3392436kB rss`.
- `p3-af-l4-intent` (147523879329): `P3-AF-BUG-006: failed as expected` on row (b) ("the app copied the file into files/Documents").
- `p3-af-l4-office` (147523879673): the 49 MiB row passes. A pass of a marker row means its labelled block threw (`expectDefect` throws `DefectGone` on a pass), so the defect was observed. The worker-0 lines of this job are missing from the saved GitHub log, so the `failed as expected` text for `P3-AF-FIND-004` could not be read from the log; the pass is the evidence, and the log gap is recorded here.
- `p3-af-l4-pdfjs-pre` (147523879339): the positive control shows its alert (`open outcome` viewer, the alert row passes).
- `p3-af-l4-redos-control` (147523879497): green (the accepted and completed rows, the 8 MiB guard).
- `p3-af-l4-leak002` (147523879935): green. `DefectGone` was not thrown by any row.
- The ZIP rows of `p3-af-l4-office` are green, `unexpected writes []`.

Next: counted run 2 is the run after this push; every row must be green in it. The markers are not removed by that rule.

## Counted run 2 of 2: 48086004344 (head 3e7bbea)

All twelve jobs green (`jobs.sh`). Marker rows checked in the saved job logs (`gh api .../jobs/<id>/logs`):

| Job                                                                      | Id                                                     | Marker lines in the log                                                                                           | Passing    | DefectGone |
| ------------------------------------------------------------------------ | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- | ---------- | ---------- |
| `p3-af-l4-redos-outline`                                                 | 147546562862                                           | `P3-AF-BUG-008: failed as expected` (one line saved; see the caveat)                                              | 3          | 0          |
| `p3-af-l4-redos-title`                                                   | 147546564023                                           | `P3-AF-BUG-008: failed as expected` (one line saved)                                                              | 3          | 0          |
| `p3-af-l4-intent`                                                        | 147546563135                                           | `P3-AF-BUG-006: failed as expected`                                                                               | 5          | 0          |
| `p3-af-l4-pdfjs-a`                                                       | 147556380815                                           | `P3-AF-BUG-007: failed as expected`, with `KILL EVIDENCE: lowmemorykiller: Kill 'com.chethan616.clearpdf' (2541)` | 1          | 0          |
| `p3-af-l4-office`                                                        | 147546562836                                           | `P3-AF-FIND-004` line not in the saved log (log gap, see the caveat); the 49 MiB row passes                       | 5          | 0          |
| `p3-af-l4-pdfjs-pre`, `-c`, `p3-af-l4-leak002`, `p3-af-l4-redos-control` | 147546562850, 147556381017, 147546562536, 147546563257 | none expected                                                                                                     | 4, 1, 2, 4 | 0          |

Caveat (log gap): the saved logs carry one of the three per-size `failed as expected` lines for each REDOS job and none for the FIND-004 row. A pass of a marker row means its labelled block threw, because `expectDefect` throws `DefectGone` on a pass; so the three REDOS sizes and the FIND-004 row each observed the defect. The ✓ lines prove the passes; the log text is not a second proof.

The pass of `p3-af-l4-pdfjs-a` carries the kill line in its verdict. Its `KILL EVIDENCE` line is the lowmemorykiller line of the run.

Marker rows and what they prove: BUG-006 (row b): the `..` and cache/ paths are copied into `files/Documents`; BUG-007 (variant a): the app is killed by lowmemorykiller after the press; BUG-008 (outline and title, all sizes): the open does not complete within 60 s; FIND-004 (49 MiB part): the part converts instead of being refused. None of these markers is a skip.

No `DefectGone` in any job log. Counted runs: 1 of 2 (48079625781) and 2 of 2 (48086004344); the next run on any change of the lane 4 code restarts the count.
