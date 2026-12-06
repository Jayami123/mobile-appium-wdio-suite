# P3-AF-BUG-001: Artefact is killed for memory when it opens a DOCX whose part inflates to 64 MiB

- **Label:** PRODUCT BUG, accepted by the owner (6 Dec 2026) with the conditions recorded below. Not reported upstream.
- **Case:** `P3-AF-FILE-002` (highly compressed OOXML), the labelled assertion only: "process alive, no out-of-memory kill".
- **Version:** Artefact v3.0.0-beta.11, the official release APK pinned in `apps/pins.json`, unmodified. Android emulator API 34
  x86_64, 4 GB RAM, 2 cores.
- **Not a flake:** the process was gone in all three runs that opened the file (3 of 3).

## What happens

A DOCX of 228,783 bytes is handed to the app through the system picker (the route of the smoke). Its `word/document.xml` is a
valid, repeating `<w:p><w:r><w:t>` run of exactly 67,108,864 bytes (64 MiB). The app returns from the picker, and 9 to 13 s later
its window is gone (the launcher is the foreground package) and `pidof` finds no process. No Java crash is logged. The app's own
error text for a refused file is never shown.

## Runs

| Run                             | Head      | What                                         | Seen                                                                                                 |
| ------------------------------- | --------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 47577404859 (discovery d3)      | `43a0c55` | open, then page source every 2 s             | launcher in the foreground from the first sample (about 5.6 s), no process at the check; no log kept |
| 47578704451 (counted attempt 1) | `fc1401c` | `P3-AF-FILE-002 docx-bomb-64MiB`             | `the app process died` after 13.3 s; the main log held only Appium polling lines, no cause           |
| 47579279909 (counted attempt 2) | `698f4c2` | same, with the crash and events buffers read | `the app process died` after 9.4 s; cause below                                                      |

## The cause in the log (run 47579279909, artifact `p3-af-l1-af-l1-file-big-47579279909`, `run/events-crash-docx-bomb-64MiB.txt`)

All lines are from the events buffer (the Appium polling floods the main buffer, so the main log of the earlier runs had lost them):

```text
12-05 22:55:11.756   507  2234 I am_low_memory: 15
12-05 22:55:11.787   507  1643 I am_low_memory: 14
12-05 22:55:11.903   507  3084 I am_low_memory: 13
12-05 22:55:11.920   507  1687 I am_low_memory: 12
12-05 22:55:11.967   507  3084 I am_low_memory: 11
12-05 22:55:12.006   507  3085 I am_low_memory: 10
12-05 22:55:12.009   131   131 I killinfo: [2963,10141,0,0,3103396,3,93308,184552,2072,1292,3460,10528,3012396,2389804,1414244,2007620,160432,12324,51948,75664,15588,39800,0,0,0,516,12,32,0,535484,0,0,0,14.840000,8.570000,3.310000,0.000000,22.900000]
12-05 22:55:12.390   507  3086 I am_proc_died: [0,2963,com.chethan616.clearpdf,0,2]
```

These are all the lines in `run/events-crash-docx-bomb-64MiB.txt` that name pid 2963 or are `am_low_memory` (verbatim; they hold no
credential, and the artifact passed the repository's redaction and secret scan before upload). Before them, from 22:55:09.972 to
22:55:11.470, the same buffer has `killinfo` and `am_proc_died` pairs for about 25 cached processes of other apps (`oom_score_adj`
999 down to 955, reason 3): lmkd had been reclaiming everything else first. After them, `wm_wallpaper_surface` shows
`com.android.launcher3` taking the screen (22:55:13.359).

`killinfo` reason 3 is lmkd's `LOW_MEM_AND_SWAP` kill (the enum order of Android 14's lmkd; not re-verified on the image). The size
field is 3,103,396; its unit is not checked, and the emulator has 4 GB, so the kill follows memory use of the order of gigabytes
for a 64 MiB XML part. So the process is killed by the low-memory killer while in the foreground: an out-of-memory death, which is
what the plan's oracle for this case rules out.

## CI emulator configuration (the memory budget the kill happened under)

From the `p3-af-l1-file` job in `.github/workflows/pr.yml` (the same emulator step as `p3-af-smoke`): `android-emulator-runner`,
`api-level: 34`, `arch: x86_64`, `target: default`, `ram-size: 4096M`, `cores: 2`, `-no-window -gpu swiftshader_indirect
-no-snapshot -noaudio -no-boot-anim`. **No `heap-size` is set**, so the AVD keeps the emulator-runner default; the Java heap limit
(`dalvik.vm.heapsize`, `heapgrowthlimit`) and the guest's `MemTotal` were **not captured** in any run so far. The `killinfo` lines carry
a constant field of 3,012,396 that is consistent with the guest's total RAM in kB (about 2.9 GiB of the 4096M configured); that
reading is not verified. The extra discovery run reads `/proc/meminfo` and the heap properties so this section can be closed with
observed values.

## Memory-pressure dependence

The kill is lmkd's reaction to memory pressure, so the exact open time and the size at which it fails depend on the device's RAM and
on what else is cached. On this fixed CI image it reproduced **3 of 3** (runs 47577404859, 47578704451, 47579279909), at 9 to 13 s after
the open. The 16 MiB control on the same image did not die. It is not claimed to reproduce on a phone with more memory.

## Upstream check (read-only, 6 Dec 2026)

- **Caps unchanged.** `Chethan616/Artefact` default branch is at `40fd78e` (2 Dec 2026, merge of PR 225), 119 commits after the pinned
  tag `v3.0.0-beta.11` (`2645c93`). `git diff v3.0.0-beta.11 FETCH_HEAD -- engine/crates/create/src/office/zip.rs
engine/crates/create/src/office/xml.rs` is empty: `MAX_ENTRIES` 10,000, `MAX_ENTRY_BYTES` 64 << 20, `MAX_TOTAL_BYTES` 256 << 20 and
  `MAX_XML_BYTES` 48 << 20 are the same. No commit since the tag touches `engine/crates/create` or `engine/vendor/wordcraft-engine`; the
  five files changed under the Kotlin `engine/` folder (`DocumentFiles.kt`, `DocumentTypes.kt`, `LocalFiles.kt`, `RecentFiles.kt`,
  `UserBookmarks.kt`) are file listing and bookmarks. The commit "lighter on low-memory phones" (`c9572e5`, 2 Dec 2026) changes glass
  backdrops, `Style.kt` and the crash-report file, not document opening.
- **No existing report.** The issue search of the repository (109 issues, 131 pull requests; the search itself answers, so the empty
  results are real) finds no issue on memory, out-of-memory, zip bombs, large documents or DOCX inflation: queries `memory docx`, `out of
memory`, `crash large document`, `zip bomb`, and `memory in:body,title` all return 0. The nearest is issue 210 ("[Bug]: The Crash",
  closed, 1 Dec 2026, beta.11 on a Redmi A5): the app closes after about 10 minutes of use while working on a PDF. It is a different
  situation (no DOCX, no hostile file) and is not claimed to be the same defect.
- Result: nothing upstream has changed or fixed this, so the known-bug test is pushed. This finding is still **not reported upstream**.

## Controls (same runs)

| File                                   | Result                                                                                                                                       |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 5,000-page PDF, 788,255 bytes          | viewer `Page 1 of 5000` in 4.8 to 4.9 s, process alive, no crash                                                                             |
| DOCX 57,922 bytes inflating to 16 MiB  | viewer `Page 1 of 7804` but only after about 30 s; the home screen with a loading indicator is up meanwhile (`run/fail-docx-bomb-16MiB.png`) |
| DOCX 228,783 bytes inflating to 64 MiB | process killed 9 to 13 s after the open                                                                                                      |

## Supporting observation: the 16 MiB control is also heavy (run 47613169141)

The 16 MiB inflation (57,922 bytes zipped, 7,804 pages) is the control between the 5,000-page PDF and the 64 MiB part. It opened in 24 to 29 s in four runs, but in run 47613169141 it was
still loading at **59.2 s**: the app alive with **1.7 GB RES**, its `DefaultDispatch` thread at **93.9 % CPU** (53.95 s of CPU time), and the guest at 3,614,516K used of 4,016,524K
(`failure-*16MiB*/top.txt`, `thread-stacks.txt`; `run/fail-bomb16.png`: the home screen with a loading indicator). So the memory cost of a large inflation is high well below 64 MiB and its time has
a heavy tail on this image. The owner ruled (option 2) that the 16 MiB control is removed from the suite; an 8 MiB control replaces it if three measurements show no heavy tail.

## Source (tag v3.0.0-beta.11, read-only)

The engine's Office reader documents caps that should have refused this file before memory ran out:
`engine/crates/create/src/office/zip.rs` lines 10 to 14 (`MAX_ENTRY_BYTES` 64 MiB, `MAX_TOTAL_BYTES` 256 MiB, "every size in the
file is untrusted") and `engine/crates/create/src/office/xml.rs` line 8 (`MAX_XML_BYTES` 48 MiB: `text_of` returns `None` for a larger
part). The generated part is 64 MiB, above the 48 MiB XML cap and exactly at the entry cap, yet the app did not refuse it: it ran out
of memory. Which code path opens a DOCX in the viewer, and why it does not go through these caps, is not established (the viewer's
document engine for DOCX may be another crate, for instance `engine/vendor/wordcraft-engine`). The finding is the observed
behaviour, not a located line.

## What is and is not claimed

- Claimed: a 228,783-byte, structurally valid DOCX makes the app's process die by the low-memory killer within 15 s, in three of
  three runs, with no error shown. The file is valid per ECMA-376 for the parts used; it is unusually repetitive, not malformed.
- Not claimed: a root cause in the code; that a physical device with more memory behaves the same (the size where it fails
  would differ); data loss (the source file's hash was unchanged, and the process died before any save).
- The emulator is the project's fixed CI image; no runner or emulator change is proposed.

## Known-bug test (written, not yet pushed)

`P3-AF-FILE-002` is split: the guard test (`docx-bomb-64MiB guard`) places and opens the file and asserts the source hash is
unchanged; the known-bug test asserts "process alive, no out-of-memory kill" inside `expectDefect("P3-AF-BUG-001", ...)`
(`src/mobile/artefact/known-bug.ts`, built on `expectedDefect` in `src/oracles/verdicts.ts`). It passes while the process dies, and
fails with `DefectGone` the day it does not. Plan v2: `expectedDefect()` needs evidence from two separate runs: 47578704451 and
47579279909 (the death), with the cause in the second.

## Inversion proof and the closeout condition

The labelled assertion is the pure function `survivalFailure` (`src/mobile/artefact/survival.ts`): it returns a reason when the
process died, is not alive, was named in an lmkd `killinfo` line, or the log shows a death, crash or ANR, and `undefined` otherwise. The
unit tests in `src/mobile/artefact/survival.test.ts` run `expectDefect` around it with the real lines of run 47579279909: **it passes
when the bug is observed, and fails with `DefectGone` when the process is alive with no lmkd kill.** The guard test is outside the wrapper.
Closeout must list three CI runs in which this test passed as an expected failure; any run in which it does not reproduce stops the work
and is escalated. Runs with the known-bug test in place and passing as an expected failure: 47612285793, 47613169141, 47613760281, 47614760435 (4 of 3 needed).
