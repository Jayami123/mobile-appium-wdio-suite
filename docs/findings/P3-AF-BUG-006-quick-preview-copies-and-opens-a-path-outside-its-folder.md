# P3-AF-BUG-006: the preview activity copies and opens a file:// path outside its folder

- **Label:** PRODUCT BUG (proposed, low severity, hardening). Not reported upstream; the maintainer decides.
- **Case:** `P3-AF-INTENT-001`, row (b) (a `..` path and a path in `cache/`). Rows (a), (c), (c-long) and the OS guard pass and are not part of this finding.
- **Version:** Artefact v3.0.0-beta.11, the pinned APK. Android emulator API 34 x86_64.
- **Evidence:** discovery run 47752750181 (round 2, probes `a-inside-shell`, `b-dotdot-shell`, `b-outside-shell`, artifacts with before and after listings as root), and the spec's own run 47756981846 (row (b) red). Two observations.

## What was observed

The only sender that can pass a `file://` URI is the shell, as uid 2000 (`su 2000 am start ...`). A third-party app cannot send one: the OS refuses it in the sender with `FileUriExposedException` (guard row passes, so this path is closed for apps that target API 24 and later).

| Sender                                         | URI                                                                             | Result                                                      |
| ---------------------------------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| shell, uid 2000                                | `file://` inside `files/`                                                       | opened in place, no copy (row (a) passes)                   |
| shell, uid 2000                                | `file://files/../cache/p3-probe-outside.pdf` (a `..` path that leaves `files/`) | copied to `files/Documents/<sha>/` and opened (row (b) red) |
| shell, uid 2000                                | `file://cache/p3-probe-outside.pdf` (a path outside `files/`)                   | copied to `files/Documents/<sha>/` and opened (row (b) red) |
| content URI, provider name `../../x.pdf`       | stored as `files/Documents/<sha>/_.._x.pdf`                                     | sanitised: no `/`, no leading dot (row (c) passes)          |
| content URI, provider name of 5,000 characters | no file created; process alive, same pid (row (c-long) passes)                  |                                                             |

## Source reading

- `engine/DocumentFiles.kt:35-38` (`workingCopy`): a `file://` path is used in place only when its canonical path is under `filesDir`. Any other path goes to the copy branch.
- `DocumentFiles.kt:39-42`: the copy is written to `filesDir/Documents/<sha>/<name>`. The name is `displayName(uri)`, which for a `file://` URI is the file name.
- `preview/QuickPreviewActivity.kt:103` and `:147`: the preview always takes the working copy (`files.workingCopy(u)`) before it reads the document.
- Consequence: the canonical-path rule protects the files folder from being read in place, but a path that leaves it is still read, and copied into the app's own folder. The read itself is the behaviour: the app opens a file outside its folder when the intent names it.

## Impact (honest)

- Low. Reach is limited to a shell-level sender (or an app that targets API below 24 and can send `file://`). The app copies a file it can already read; the copy stays in its own folder. No write goes outside `files/` or `cache/`, and the process survives.
- The concern is the principle: an exported activity that opens whatever path an intent names. Hardening: refuse a `file://` path that is not inside `files/` (canonical check), or treat it as a content read through a provider.

## Not claimed

- Not verified: a real third-party app on API 34 cannot send `file://` (the sender exception is the observed result of the fixture caller on this image, which targets API 34).
- Save write-back for the in-place file (row (a)) is an open backlog item, not part of this finding.
