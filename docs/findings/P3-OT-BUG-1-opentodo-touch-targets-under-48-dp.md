# P3-OT-BUG-1: OpenTodo controls are smaller than 48 dp

- **Label:** SUSPECTED PRODUCT BUG (deterministic; awaiting the owner's ruling, stop S1).
- **Case:** `P3-OT-A11Y-002`, red in every run. No pass is claimed.
- **Version:** OpenTodo Android v1.11.0, the official release APK pinned in `apps/pins.json`, unmodified. Display 320x640 at 160 dpi, so one pixel is one dp.
- **Not reported upstream.**

## What happens

The page-source audit reads the bounds of every interactive node of the app on four screens (Inbox, Today, Upcoming and the add dialog) and divides
them by the density. Containers (a node that spans 80% of the display or encloses another control) are not counted. The same controls are under
48 dp in discovery run 47615556303 and in counted runs 47616476964 and 47617296948:

| Screen     | Control                                         | Size in dp |
| ---------- | ----------------------------------------------- | ---------- |
| Inbox      | Open menu                                       | 40x41      |
| Inbox      | Display options                                 | 32x33      |
| Inbox      | Inbox menu                                      | 36x33      |
| Today      | More actions                                    | 36x33      |
| Today      | Open Upcoming                                   | 98x18      |
| Today      | Close the day                                   | 126x32     |
| Add dialog | Close                                           | 36x32      |
| Add dialog | When, Priority, Label, Estimate, Project, Notes | 38x38      |
| Add dialog | the title field                                 | 296x42     |

At font scale 2.0 the four bottom-bar buttons are 25x112 dp. No control leaves the display at 2.0, so that half of the case holds.

## Evidence

Dumps `audit-inbox`, `audit-today`, `audit-upcoming`, `audit-add-dialog` and `audit-inbox-font2` in the artifacts `p3-ot-l2-ui-47616476964` and
`p3-ot-l2-ui-47617296948` (opentodo/run/). The log lines `small target:` list every finding.

## Open question for the owner

D16: an allowlist entry is the `expectedDefect` route. Not added. Options: (a) allowlist these entries naming this finding, so the gate stays green and
fails on any new small target; (b) keep the case red; (c) mark the case PARTIAL "blocked by P3-OT-BUG-1".
