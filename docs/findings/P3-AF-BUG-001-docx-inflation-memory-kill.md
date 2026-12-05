# P3-AF-BUG-001: Artefact is killed for memory when it opens a DOCX whose part inflates to 64 MiB

- **Label:** PRODUCT BUG (proposed by the build session; awaits the owner's ruling at stop S1). Not reported upstream.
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
22:55:11.756  I am_low_memory: 15          (then 14, 13, 12, 11, 10: the system trimming background processes)
22:55:09-11   I killinfo / am_proc_died      lmkd kills about 25 cached processes of other apps, reason 3
22:55:12.009  I killinfo: [2963,10141,0,0,3103396,3,...]   pid 2963 = the app, uid 10141, oom_score_adj 0 (the foreground app), reason 3
22:55:12.390  I am_proc_died: [0,2963,com.chethan616.clearpdf,0,2]
22:55:13.359  I wm_wallpaper_surface ... com.android.launcher3   (the launcher takes the screen)
```

`killinfo` reason 3 is lmkd's `LOW_MEM_AND_SWAP` kill (the enum order of Android 14's lmkd; not re-verified on the image). The size
field is 3,103,396; its unit is not checked, and the emulator has 4 GB, so the kill follows memory use of the order of gigabytes
for a 64 MiB XML part. So the process is killed by the low-memory killer while in the foreground: an out-of-memory death, which is
what the plan's oracle for this case rules out.

## Controls (same runs)

| File                                   | Result                                                                                                                                       |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 5,000-page PDF, 788,255 bytes          | viewer `Page 1 of 5000` in 4.8 to 4.9 s, process alive, no crash                                                                             |
| DOCX 57,922 bytes inflating to 16 MiB  | viewer `Page 1 of 7804` but only after about 30 s; the home screen with a loading indicator is up meanwhile (`run/fail-docx-bomb-16MiB.png`) |
| DOCX 228,783 bytes inflating to 64 MiB | process killed 9 to 13 s after the open                                                                                                      |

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
