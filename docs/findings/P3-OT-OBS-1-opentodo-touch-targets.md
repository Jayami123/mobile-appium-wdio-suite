# P3-OT-OBS-1: OpenTodo touch-target sizes (observation)

- **Label:** OBSERVATION. **P3-OT-BUG-1 is withdrawn** (the only control under 24 dp passes the WCAG 2.5.8 spacing exception). The ID is not reused.
- **Case:** `P3-OT-A11Y-002`, green with no wrapper. Not reported upstream.
- **Version:** OpenTodo Android v1.11.0, the official release APK pinned in `apps/pins.json`, unmodified. Display 320x640 at 160 dpi, so one pixel is one dp.
- **Runs:** 47615556303 (discovery), counted runs 47616476964, 47617296948, 47618080559, 47620862443.

## Touch area

The touch area equals the reported bounds. The app is a WebView page: no Compose `minimumInteractiveComponentSize`, no `TouchDelegate`, no clickable parent
(enclosing containers are dropped by the audit). The page stylesheet sets 44 px minimums only under `@media (pointer: coarse)` (`web/src/index.css:1846`, `:1862`).

## Pointer caveat

The emulator reports only `virtio_input_multi_touch` devices (Classes KEYBOARD, TOUCH, TOUCH_MT, SWITCH). It was not verified that the WebView matches
`pointer: coarse` here. If it does not, the 44 px rules do not apply in this environment and the sizes below may differ on a phone.

## Under 24 dp

| Screen | Control       | Size in dp | WCAG 2.5.8 spacing exception |
| ------ | ------------- | ---------- | ---------------------------- |
| Today  | Open Upcoming | 98x18      | applies (run 47620862443)    |

A 24 dp circle centred on it touches no other target, so it passes 2.5.8. The case asserts that no control is under 24 dp without this exception.

## 24 to 48 dp (Android guideline, logged as `OBSERVATION`, not asserted)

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

A separate assertion passes: Add task, Inbox, Today, Upcoming and Search are present and no control leaves the display.
