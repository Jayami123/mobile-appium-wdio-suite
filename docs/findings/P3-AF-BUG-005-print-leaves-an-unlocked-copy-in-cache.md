# P3-AF-BUG-005: printing a protected PDF leaves an unlocked copy in the app's cache

- **Label:** PRODUCT BUG (proposed). Not reported upstream; the maintainer decides. The impact is residue after the session, not a remote exposure.
- **Cases:** `P3-AF-LEAK-001` (print cache). The known-bug test is an expected failure; the control (a plain print) is green.
- **Version:** Artefact v3.0.0-beta.11, the pinned APK, unmodified. Android emulator API 34 x86_64 in CI, read as root.
- **Evidence:** run 47697364096 (discovery 6, first observation), counted run 47699443484 (LEAK 2 of 2: control and expected failure), final tree run 47701323764 (LEAK 2 of 2). Evidence file: [docs/evidence/p3-af-lane3.md](../evidence/p3-af-lane3.md).

## What is measured

The protected PDF is made with the app's own `Set password` flow (run 47695664006, discovery 5: `<title>_protected.pdf`, 1369 bytes, in Downloads, opens only with the password). The case then opens it through the picker, enters the password by keycodes, and prints it through the PDF overflow menu, `Print`, which opens `com.android.printspooler`. After the print and a force-stop, the app's cache is listed as root.

Observed (three times, the same result):

| Run         | Step                     | Cache listing after print and force-stop                                              |
| ----------- | ------------------------ | ------------------------------------------------------------------------------------- |
| 47697364096 | discovery 6              | `out-100213860858.pdf`, 714 bytes, `%PDF-1.5`, no literal `/Encrypt`, sentinel found  |
| 47699443484 | LEAK case, counted run 1 | `out-92362199867.pdf`, 713 bytes, no `/Encrypt`, sentinel found (an expected failure) |
| 47701323764 | LEAK case, final tree    | `out-105102904144.pdf`, 714 bytes, no `/Encrypt`, sentinel found                      |

The cache listing, from run 47699443484:

```
-rw------- 1 u0_a141 u0_a141_cache  713 2026-12-06 20:46 out-92362199867.pdf
```

Before the print there was no `out-*` file. The control is a plain (unprotected) PDF printed the same way: after print and force-stop it leaves no `out-*` file (discovery 2, run 47686809379, and discovery 3, run 47688529077; the control of 47699443484 and 47701323764). So the copy is specific to the protected print.

The oracle is: any `out-*.pdf` in the app's cache without a literal `/Encrypt` after Print and force-stop. The case does not delete the file; the `out-*` files this run created were removed after they were recorded.

## Source

- `AppViewModel.kt:665` to `690`: printing an encrypted document uses `unlockedCopy(doc)` and queues the copy on `prints` (`666` and `667`). `672` defines `unlockedCopy`.
- `AppViewModel.kt:2370`: `tempFile` writes `cacheDir/out-${System.nanoTime()}.<ext>`.
- `MainActivity.kt:225` to `247`: the print adapter copies the file in `onWrite` and never deletes it. No code deletes `out-*` files (checked by grep).
- The Remove password control (`AppViewModel.kt:2429`) delivers its unlocked copy with `deliver` (`2360`), which calls `file.delete()`. The print path does not use `deliver`.

## Impact

The copy is an unlocked PDF in the app's private cache. It is not readable by other apps. It is reachable with root, or on a debuggable or rooted device. `allowBackup` is off and the backup case shows the app is not backed up (see [P3-AF-FIND-002](P3-AF-FIND-002-no-data-extraction-rules.md)), so the copy does not leave the device by backup. The exposure is residue after the session, and it stays until the cache is cleared.

## What is not known

- Whether the cache is cleared by the system under storage pressure, or by the app at a later time, is not measured.
- The Remove password control was not reached in the case (the `Remove password` tab matched twice), so the case's control is the plain print, not that flow. The control (a plain print) shows that the scan reports nothing where no protected copy was made; it does not test the Remove password flow.
- Whether a print to a real printer or a PDF service leaves the same copy is not measured. The emulator used the system print spooler only.

## Upstream

Not reported. The maintainer decides whether and when to report it.
