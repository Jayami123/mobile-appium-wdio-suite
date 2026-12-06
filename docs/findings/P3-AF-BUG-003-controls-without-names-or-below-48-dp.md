# P3-AF-BUG-003: unnamed controls and touch targets below 48 dp

- **Label:** PRODUCT BUG, accepted by the owner (6 Dec 2026) with the padding and upstream checks recorded below. Not reported upstream. An accessibility defect, measured, not a crash.
- **Cases:** `P3-AF-A11Y-001` (names) and `P3-AF-A11Y-002` (targets). The allowlists of those gates name this finding; they are not pushed until it is accepted.
- **Version:** Artefact v3.0.0-beta.11, the pinned APK. Android emulator API 34 x86_64, display 320x640 at 160 dpi (1 dp = 1 px).

## What is measured (lane 2 discovery h2, run 47637318033; dumps `h2-scale1-*.xml`, audits `h2a-audits-scale1.json`)

Audit rule: an interactive (clickable, enabled) node of the app. Named = it or a descendant has text or a content description (Compose merges a labelled child into a clickable parent). Target
size = bounds divided by the density. Font scale 1.0.

| Screen                                                                                         | Interactive      | Unnamed (merged)                                                                                                                   | Named below 48 dp                                               |
| ---------------------------------------------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| home                                                                                           | 14               | 0                                                                                                                                  | `All` 63 x 46, `Notes` 86 x 46, `To-Do` 90 x 46, `PDFs` 31 x 46 |
| Create sheet                                                                                   | 10               | 1: a clickable `View` `[0,0][320,640]` (the full-screen scrim)                                                                     | 0                                                               |
| Settings                                                                                       | 9                | 1: a clickable `View` `[224,455][288,503]` (64 x 48, the control at the end of the `Haptic feedback` row, no label or description) | 0                                                               |
| viewer (audited from the subtree holding its `Back`; the home nodes stay in the tree under it) | 10 after scoping | 0                                                                                                                                  | `Back` 42 x 48, `Draw` 35 x 60                                  |

Strict-only misses (a clickable parent whose own text is empty but whose child is labelled) are not counted: 12 of 14 on home are of that kind and are merged names.
Font scale 2.0 (same run, `h2b-audits-scale2.json`): no named interactive node is outside the display on any of the four screens; `A11Y-002`'s second clause passes without an allowlist.

## Reading

The plan's gates (names, 48 dp) fail on these nodes. The audit reads the bounds the accessibility tree reports, which is what a service such as TalkBack uses to place a focus rectangle.

## Padding and upstream check (read-only, 6 Dec 2026)

- **No padding to 48 dp in the source.** `git grep minimumInteractiveComponentSize` finds nothing at the tag `v3.0.0-beta.11` and nothing at the default branch `40fd78e`: the app's controls are custom `Glass*`
  composables, not Material components that pad themselves. The four home tabs are `DeskChip` (`ui/home/HomeScreen.kt` line 463), `GlassChip(height = 46.dp, ...)`: an explicit 46 dp height, so the reported
  46 dp is the real target height. At the default branch the same chip still has `height = 46.dp` (line 568). The hypothesis that the real target is larger than the reported bounds is not supported.
- The Settings row is `ToggleRow(icon, tint, stringResource(R.string.settings_haptics), null, GlassSettings.haptics)` (`ui/desk/SettingsScreen.kt` line 156): the row has a label, and the switch at the end of
  it is the unlabelled node. Not changed upstream by this check; the Create sheet scrim and the viewer's `Back` and `Draw` sizes were not traced in the source (measured only).
- Nothing upstream has fixed these: the controls and the 46 dp height are unchanged at `40fd78e`.

## Allowlist

`tests/lane-artefact/lane2/a11y-support.ts` lists exactly these eight entries, each naming this finding; `src/mobile/artefact/a11y-gate.ts` fails an entry that no longer reproduces (so the list cannot
outlive the defect), and `a11y-gate.test.ts` proves it. Adding the first entry is the `expectDefect` route and therefore stop S1.
