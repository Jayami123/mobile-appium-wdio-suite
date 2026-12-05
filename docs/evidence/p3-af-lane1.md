# P3 Artefact lane 1 (edit, hostile files, process death): evidence

Artefact v3.0.0-beta.11, official unmodified APK, Android emulator API 34 x86_64 in CI. Plan note:
[docs/plans/2026-12-06-p3-af-lane1.md](../plans/2026-12-06-p3-af-lane1.md). Artifacts expire 14 days after their run; the
excerpts here are what stays. No secret appears in this file.

## Runs

| Run | Head | Kind | Result | Label | Note |
| --- | ---- | ---- | ------ | ----- | ---- |

None yet. The first push is the discovery run (uncounted, one allowed).

## Budget

Discovery 0 of 1 (a second only if the first died of an ENVIRONMENT or CI cause before it probed anything). Counted 0 of 5.
Voids 0 (two is S5). Extra docs pushes 0 of 2.

## Checks

- `npm run check` before the first push: `# tests 212`, `# pass 212`, `# fail 0`, `# skipped 0`.
- actionlint 1.7.12 (downloaded from the release page): no findings on `.github/workflows/pr.yml`.

## Decisions applied

Defaults of the build prompt (D1 to D19), unchanged so far. Suites `af-l1-d1` to `af-l1-d5` are the temporary discovery
suites (one per runner, a matrix of one job, `continue-on-error`); `P3_LANE: artefact` in the emulator step decides the lane
(`src/mobile/artefact/lane-suites.test.ts`).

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
