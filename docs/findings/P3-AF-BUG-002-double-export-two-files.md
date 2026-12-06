# P3-AF-BUG-002: a double tap on "Export as PDF" writes two files

- **Label:** PRODUCT BUG, accepted by the owner (6 Dec 2026) with two conditions, both recorded below. Not reported upstream.
- **Case:** `P3-AF-RACE-001` (double-tap Save or Export). Plan oracle: "one output file, valid". The labelled assertion is "exactly one exported file".
- **Version:** Artefact v3.0.0-beta.11, the official release APK pinned in `apps/pins.json`, unmodified. Android emulator API 34 x86_64 (the CI image).
- **Runs:** 47613760281 (counted attempt 4) and 47614760435 (third discovery push, uncounted; BUG-002 observation 2), in **both** variants each (four reproductions). The earlier run 47613169141 failed before the export
  (a test bug: the control was searched by text and the label is a description). Plan v2 wants two separate runs for `expectedDefect()`: the second is the next push,
  which is why the known-bug test is written but not yet pushed.

## What happens

A DOCX is opened through the picker. In the viewer, `Export as PDF` writes `<title>.pdf` to `/sdcard/Download` at once and shows `Saved as <name> in Downloads (7.8 KB)`
(discovery run 47612285793, e1a, a single tap). Two taps in quick succession write **two** files; the system makes the second name unique:

| Variant (run 47613760281)                                                 | MediaStore rows added                                                              | Files in Downloads |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------ |
| two element `click()` calls back to back, no wait                         | `p3af-47613760281-race-001-clicks.pdf`, `p3af-47613760281-race-001-clicks (1).pdf` | the same two       |
| one W3C double tap anchored to the element (`mobile: doubleClickGesture`) | `p3af-47613760281-race-001-double.pdf`, `p3af-47613760281-race-001-double (1).pdf` | the same two       |

(`run/actions.log`, artifact `p3-af-l1-af-l1-race-47613760281`: `MediaStore rows [...]` and `Downloads files [...]` lines; the app's own confirmation shows once, for the first
name.) The count was stable for 3 s before it was read, so it is not a late write. The validity of the second file was not checked (the case stopped at the count); the guard test
now checks every file the app wrote.

## Source (tag v3.0.0-beta.11, read-only)

`android/app/src/main/java/com/chethan616/clearpdf/ui/AppViewModel.kt`, `exportOffice` (lines 2845 to 2854): every call does `viewModelScope.launch`, makes a new temp file, runs the
export and calls `deliver(...)`, which calls `DocumentFiles.saveToDownloads` (`engine/DocumentFiles.kt` line 188, "made unique by the system if taken") and shows the confirmation. There is
no in-flight flag, no `busy` check and no de-duplication in that path (the `job()` helper, line 2344, has none either, and `exportOffice` does not use it). Two calls therefore make two
files. The viewer's menu rows call it directly (`ui/viewer/PageMenu.kt` line 96, `ViewerSheets.kt` line 121, `QuickTools.kt` line 97).

## Upstream check (condition 1, read-only, 6 Dec 2026)

At the default branch `40fd78e` (2 Dec 2026) `exportOffice` is unchanged in substance: `AppViewModel.kt` lines 3320 to 3329 still read `val eng = engine ?: return`, then
`viewModelScope.launch { val out = tempFile(format); ...; runCatching { eng.command { exportOffice(...) } }.onSuccess { deliver(out, name, ...) } }`. There is **no in-flight
guard**, no `busy` check and no de-duplication (the function was only moved down the file). The viewer entry points still call it directly (`ui/sheets/SheetViewer.kt` line 1085, and
two internal callers at lines 803 and 2931). `DocumentFiles.saveToDownloads` still says "made unique by the system if taken" (line 189 there). It is not guarded upstream, so the work continues.

## Fairness (condition 2): the control is enabled and visible when the second tap lands

The race must be reachable by a person, so the spec records the state of `Export as PDF` between the two taps and asserts it. Variant 1 (two element clicks): after the first click the spec
re-finds the control by name and reads its `enabled` and `displayed` attributes from the page source and from the element, logs them (`fairness: ...`), and the guard test asserts that
the control is present, enabled and displayed, then lands the second click on it. Variant 2 (the W3C double tap) is one atomic gesture with no moment between taps, so the state is read
immediately before it and the log says so. A control that was disabled or gone at the second tap would fail the guard test: the test cannot bypass a disabled control unnoticed. (Result, run 47614760435: variant 1 logged `fairness: between the two taps Export as PDF is page source enabled=true displayed=true; usable=true`; variant 2 logged the same before the
gesture. The guard tests passed, so the control was enabled and displayed when the second tap landed; the race is reachable.)

## What is and is not claimed

- Claimed: on this build, two quick taps on `Export as PDF` leave two output files, in two of two variants of one run.
- Not claimed: that the duplicate is invalid or that any data is lost (the source file's hash is unchanged by the case), or that a person can tap fast enough on a phone. A person's double tap
  on a slower screen may land after the busy state; this is a race the plan names, and the test drives it as fast as the element API and the W3C gesture allow.

## Known-bug test (written, not pushed)

`P3-AF-RACE-001` is split per variant: a guard test (the app confirms, every file written is a valid PDF, no crash or ANR) and a known-bug test whose only assertion, `exportCountFailure`
(`src/mobile/artefact/exports.ts`), sits inside `expectDefect("P3-AF-BUG-002", ...)`. The unit tests in `src/mobile/artefact/exports.test.ts` run it with the two names above: **it passes
with two files and fails with `DefectGone` with one.** Closeout lists three CI runs in which it passed as an expected failure; a run that does not reproduce stops the work.

## Observation 2 (run 47614760435, uncounted)

Both variants again made two files: `...-clicks-bug.pdf` and `...-clicks-bug (1).pdf`; `...-double-bug.pdf` and `...-double-bug (1).pdf` (MediaStore rows and Downloads files agree). The
guard tests passed (every file the app wrote is a valid PDF, no crash or ANR) and the known-bug tests passed as expected failures. Known-bug runs so far: 47613760281 (not as a wrapped test: the
labelled assertion failed in the unwrapped test), 47614760435 (wrapped, 2 of 2). The next push (counted attempt 5) is the third.
