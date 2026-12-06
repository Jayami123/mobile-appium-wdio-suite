# P3-OT-BUG-1: OpenTodo controls with a touch area under 24 dp

- **Label:** PRODUCT BUG, under `expectDefect` in `P3-OT-A11Y-002` (touch-target test). Reported only for controls under 24 x 24 dp (WCAG 2.2 AA, 2.5.8).
- **Not reported upstream.**
- **Version:** OpenTodo Android v1.11.0, the official release APK pinned in `apps/pins.json`, unmodified. Display 320x640 at 160 dpi, so one pixel is one dp.
- **Runs:** 47615556303 (discovery), 47616476964, 47617296948, 47618080559 (counted).

## Touch area check

The touch area is not bigger than the reported bounds. The app is a WebView page: there is no Compose `minimumInteractiveComponentSize`, no
`TouchDelegate` and no clickable parent (the audit drops enclosing containers). The page stylesheet sets 44 px minimums only under
`@media (pointer: coarse)` (`web/src/index.css:1846`, `:1862`). The test logs the input devices of the emulator (`dumpsys input`) so a run shows
whether the pointer is coarse here. Caveat for the owner: if the emulator does not report a coarse pointer, the 44 px rule does not apply in this
environment, and the measurement may reflect the environment, not a phone.

## Product bug: under 24 x 24 dp

| Screen | Control       | Size in dp | Note                                                                 |
| ------ | ------------- | ---------- | -------------------------------------------------------------------- |
| Today  | Open Upcoming | 98x18      | Height under 24 dp. The WCAG spacing exception may apply (see below) |

The test logs, for each such control, whether the 2.5.8 spacing exception applies (a 24 dp circle centred on the target touches no other target).
If it applies the control passes WCAG 2.5.8 and this finding is void: the owner should read the log line `under 24 dp:` before upstream.

## Observation: 24 to 48 dp (Android guideline, no wrapper)

These meet WCAG 2.5.8 but are under Android's 48 dp guideline. They are logged as `OBSERVATION (24 to 48 dp, Android guideline)` and not asserted.

| Screen     | Control                                         | Size in dp |
| ---------- | ----------------------------------------------- | ---------- |
| Inbox      | Open menu                                       | 40x41      |
| Inbox      | Display options                                 | 32x33      |
| Inbox      | Inbox menu                                      | 36x33      |
| Today      | More actions                                    | 36x33      |
| Today      | Close the day                                   | 126x32     |
| Add dialog | Close                                           | 36x32      |
| Add dialog | When, Priority, Label, Estimate, Project, Notes | 38x38      |
| Add dialog | the title field                                 | 296x42     |

## Font scale 2.0

A separate test, outside the wrapper, passes: at font scale 2.0 Add task, Inbox, Today, Upcoming and Search are present and no control leaves the display.

## Evidence

Dumps `audit-*` in the artifacts of the runs above (opentodo/run/). The log lines `small target:`, `under 24 dp:` and `OBSERVATION` list every finding.
