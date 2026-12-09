# P3-AF-FIND-003: copied PDF text carries no sensitive clip flag

- **Label:** OBSERVATION (hardening). Not a bug: the app does what the source says. Not reported upstream.
- **Case:** `P3-AF-LEAK-002`, part (a). The copy path is asserted: the positive arm shows the "Copy text" row and the clip reader sees the clip. The copy-disallowed control is refused. Part (b), Read Aloud, is a documented namedSkip (no TTS engine on this image).
- **Version:** Artefact v3.0.0-beta.11, the pinned APK. Android emulator API 34 x86_64.
- **Evidence:** discovery run 47752750181 (the clip read after a copy: `clip length=14`, `clip extras=null`), and spec run 47756981846 (green; the same clip line). Two observations.

## What was observed

- A long press on the sentinel word of a copy-allowed PDF selects it; the selection menu shows "Copy text" (about 280 ms after the press). The tap copies.
- The fixture's clip reader, brought to the foreground after the copy, reads a clip of 14 characters (the sentinel word). Its description has no `IS_SENSITIVE` extra: the reader logs `clip extras=null`.
- The control arm (the same text in a PDF whose permissions clear the copy bit) shows no "Copy text" row after a 1000 ms and a 1500 ms press. The app honours the permission.

## Source reading

- `ui/AppViewModel.kt:1182-1185` `copyText`, and `:1213-1221` `copySelection`: `setPrimaryClip(ClipData.newPlainText(...))`. No `ClipDescription` extras are set, so `EXTRA_IS_SENSITIVE` is absent.
- Android documents `EXTRA_IS_SENSITIVE` (API 33 and later) as the flag that keeps copied content out of the clipboard preview and suggestions. An app that copies a PDF's text can set it.

## Impact (honest)

- Low. The clipboard preview of the copied text is visible to the user on screen when they copy it; the concern is a copy from a sensitive document (a statement or a record) appearing in a system clipboard preview or a suggestion, where the system would hide it if the flag were set.
- Not shown to be an exploit here. The only clip read was by the fixture app, focused on screen, as the platform allows.

## Suggested change (for the maintainer)

- Set `ClipDescription.EXTRA_IS_SENSITIVE` on the clip made by `copyText` and `copySelection` (`PersistableBundle` extras, API 33 and later, with the app's minimum SDK checked).

## Not claimed

- Not verified: how the system clipboard preview on a phone shows this clip (the emulator has no clipboard UI to read).
