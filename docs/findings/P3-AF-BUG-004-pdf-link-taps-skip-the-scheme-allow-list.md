# P3-AF-BUG-004: link taps in a PDF skip the scheme allow-list

- **Label:** PRODUCT BUG (proposed). Not reported upstream; the maintainer decides. A user confirmation gates all links except `tel` and `mailto`, but the dialog hides the path and query, and the allow-list the engine ships is bypassed.
- **Cases:** `P3-AF-PDFACT-001` (link taps). The known-bug rows of the case pass as expected failures; the two control rows (`https`, `mailto`) are unwrapped.
- **Version:** Artefact v3.0.0-beta.11, the pinned APK, unmodified. Android emulator API 34 x86_64 in CI.
- **Evidence:** run 47688529077 (discovery 3, the table below), counted runs 47693093698 and 47699443484 (PDFACT 8 of 8 each, as 2 controls and 6 expected failures), final tree run 47701323764 (PDFACT 8 of 8). Evidence file: [docs/evidence/p3-af-lane3.md](../evidence/p3-af-lane3.md).

## What the engine allows and what the app does

The engine's document allow-list is `DOCUMENT_SCHEMES = ["https", "http", "mailto"]` (`engine/crates/engine/src/links.rs:40`), with a length cap `MAX_DOCUMENT_URL = 2048` (`links.rs:44`). The check that uses them is `document_url` (`links.rs:93` to `123`). Nothing outside `links.rs` and its own tests calls `document_url`; it is not re-exported at `lib.rs:146`. The app does not use it for PDF links.

The app's own handling, read at the pinned tag:

- `AppViewModel.kt:519` `tapLink`: line 539 starts `mailto` and `tel` with `ACTION_VIEW` and no prompt; line 540 sends every other scheme to `linkPrompt`.
- `AppViewModel.kt:561` `answerLink` (body 561 to 564) starts `ACTION_VIEW` for whatever string it holds, for any scheme.
- `ui/ClearApp.kt:491-493` shows only `scheme://host` in the dialog, so the path and query are hidden.

So a link outside the allow-list is offered (a dialog) or started with no dialog (`tel`), and a 3000-character link is not refused because the length cap is never applied.

## What is measured (run 47688529077, discovery 3; the same rows in the counted runs)

Each row is one link annotation of a generated PDF (`src/fixtures/artefact-links.ts`). `Open` was tapped for every scheme on the throwaway emulator, so the START line is the oracle. The table is the observed result.

| Row        | Link                                      | Dialog                                                                                 | START line after Open                                                                               | Crash | Result                                  |
| ---------- | ----------------------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ----- | --------------------------------------- |
| tel        | `tel:*%2306%23`                           | none                                                                                   | `act=VIEW dat=tel:xxxxx cmp=com.android.dialer/.main.impl.MainActivity` code 0; dialer foreground   | no    | `tel` is not on the allow-list          |
| mailto     | `mailto:a@b.test?attach=...`              | none                                                                                   | `act=VIEW dat=mailto:...` code -91 ("No app on this phone can do that")                             | no    | control: on the allow-list              |
| https      | `https://example.test/a`                  | "Open web page"; "Do you want to open the page at https://example.test?"; Cancel, Open | none after Cancel                                                                                   | no    | control: dialog shown, Cancel closes it |
| file       | `file:///sdcard/Download/x.pdf`           | "file://?"                                                                             | none; the app process dies on Open                                                                  | yes   | not on the allow-list                   |
| content    | `content://com.android.contacts/contacts` | shown                                                                                  | `dat=content://com.android.contacts/... cmp=com.android.contacts/.activities.PeopleActivity` code 0 | no    | another app is launched from the PDF    |
| javascript | `javascript:alert(1)`                     | "javascript://null?"                                                                   | `act=VIEW dat=javascript:` code -91                                                                 | no    | not on the allow-list                   |
| smb        | `smb://h/s`                               | shown                                                                                  | `act=VIEW dat=smb://h/...` code -91                                                                 | no    | not on the allow-list                   |
| long https | 3000-character `https` link               | shown: NOT refused                                                                     | `dat=https://example.test/... cmp=org.chromium.webview_shell/.WebViewBrowserActivity` code 0        | no    | the 2048 cap is never applied           |

The `mailto` query (`attach=`) is not visible in the START line: Android redacts the data there. The case is graded on the scheme only.

The rows `tel`, `file`, `content`, `javascript`, `smb` and the long `https` are wrapped in the known-bug marker. They pass only as expected failures and fail with `DefectGone` the day the bug is fixed.

The crash, from the discovery 3 log (`link-04`):

```
E AndroidRuntime: FATAL EXCEPTION: main
E AndroidRuntime: android.os.FileUriExposedException: file:///sdcard/Download/x.pdf exposed beyond app through Intent.getData()
```

## Reading

- `tel` and `mailto` start with no dialog, and the pass rule ("only https, http and mailto may be offered or started") fails for `tel`.
- Every other scheme is offered in a dialog that hides the rest of the link. Once the user confirms, the app starts whatever the link says, including schemes with no handler (`javascript:`, `smb:`) and content owned by another app (`content:`).
- The engine's allow-list would refuse all of these. The app's path does not call the engine's check, so the allow-list has no effect on PDF links.

## Impact

A PDF can start another app or open a page the user did not see in full, after a confirmation that shows only `scheme://host`. The `file:` row ends the app process (`FileUriExposedException`) on the emulator. The emulator is a throwaway device; the apps the links started were force-stopped between rows as harness cleanup, so that cleanup is not part of the finding.

## What is not known

- The in-app link list (`openLink`, `AppViewModel.kt:548`, which starts `mailto` and `tel` at once and asks for `http` and `https`) was never run. No UI route to it was proven. Its behaviour is not in this finding.
- Whether any real user confirms a link that shows only `scheme://host` is not measured.
- The `mailto` query is not observed (redacted in the START line).
- Only the emulator's installed handlers were used. A device with other apps may start different activities.

## Upstream

Not reported. `Chethan616/Artefact` is not contacted by this lane. The maintainer decides whether and when to report it.
