# P3 OpenTodo lane 2: evidence

Running log. Plan note: docs/plans/2026-12-06-p3-ot-lane2.md. Branch `feat/2026-12-06-p3-ot-lane2`, PR https://github.com/Jayami123/mobile-appium-wdio-suite/pull/17.

## Run table

| Run         | Head    | Kind      | Result                                                                                                                                 |
| ----------- | ------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 47615556303 | cb00ca7 | discovery | job `p3-ot-l2-discovery` ran 3m45s and probed everything below; two probes failed on an oversized `adb shell` argument and a stale tap |

## Discovery findings (artifact p3-ot-l2-discovery-47615556303, opentodo/run/)

- Device: density 160, display 320x640 (one pixel is one dp), rotation accelerometer 1 user 0, font_scale unset, night mode no.
- Package (`dumpsys package app.opentodo`): `pkgFlags=[ HAS_CODE ALLOW_CLEAR_USER_DATA ]` (no ALLOW_BACKUP, no DEBUGGABLE). Components with
  intent filters in the resolver tables: BootReceiver, the five widgets, MainActivity, PushReceiver (and androidx library components).
- A11Y audit (names, targets under 48 dp, bounds), dumps `audit-*`:
  - unnamed: only full-screen clickable `View` containers (bounds the whole page), on every screen; no named-less control otherwise.
  - small targets: Inbox "Open menu" 40x41 dp, "Display options" 32x33, "Inbox menu" 36x33; the add dialog's "Close" 36x32, "When", "Priority", "Label",
    "Estimate", "Project" 38x38, "Notes" 38x38; Today "Open Upcoming" 98x18, "Close the day" 126x32; Search results rows 320x18 to 34. At font scale 2.0
    the bottom bar buttons are 25x112 dp. None is outside the display.
- Rotation (dump 014): the text typed into the add dialog read back as empty after rotating to landscape ("Add a task…" placeholder shown).
  SUSPECTED PRODUCT BUG for STATE-001; one observation so far, the counted runs decide.
- Offline queue: with the proxy blocking, 3 tasks added in the app; after force-stop and restore all 3 reached the server within 3 s, with no sign-in
  needed. A request held and then reset gave exactly one task. Two taps on the dialog's Add task gave one task.
- Settings: sections YOU (Account, Workspaces, Appearance), APP, DATA, SERVER. No "ncrypt" text on the Settings page itself; encryption sits
  under Account (docs/settings-you.md: "End-to-end encryption"; EncryptionPanel.tsx: "Set up encryption", "Lock this device").
- Back stack: not recorded (the probe failed on a stale tap after the Search overlay). The case log is rewritten from MainActivity.kt:166-176.
- Intents: the probe with a 100 KB argument failed in `adb shell`; lane 2 uses 60 KB and files.
- Logcat: 1.6 M chars, no seeded credential value and no `opentodo_session=` shape.
- `GET /api/v1/me` field names include `encryption`.

## Decisions applied

- D15 baselines: the first counted run writes candidate PNGs under `artifacts/opentodo/candidates/` and compares each picture with a second capture
  of itself (noise limit 0.5% of unmasked pixels, start value); baselines are committed after a green run.
- D16: no allowlist. A11Y gates assert strictly; a failure on a product control is a finding (S1).
- Full-screen containers (80% of the display or more) are not controls in the A11Y audits.
- MASVS-002 turns encryption on for memberA in the app; the job's harness is torn down, so the account is not restored.
- FILE-001: `am` cannot send 100 URIs, so the many-files part is not covered (recorded here).

## Counted run 1 (47616476964, head 7b51127): per case

Green: P3-OT-MASVS-001, MASVS-003, FILE-001 (masvs 3/3); NET-001, NET-002, STATE-002, RACE-001, RACE-002 (net 5 of 6); A11Y-003 (light and dark),
VIS-001 and VIS-002 (they wrote candidate PNGs, noise between two captures of the same screen 0.00000, no baseline to compare yet). Whole wdio times
are under 5 minutes in every job. The adb root step worked in all four jobs.

| Case          | Label                 | Evidence and root cause                                                                                                                                                                                                                                                                              | Next step                                                                              |
| ------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| A11Y-001      | TEST BUG              | the only "unnamed" nodes were the add dialog's two clickable Views [0,24][320,394], which enclose Close, the field and the chips (dump 026-audit-add-dialog.xml): containers, not controls. The three full screens had no unnamed control.                                                           | a node that encloses another interactive node is a container (audit rule, in the spec) |
| A11Y-002      | SUSPECTED PRODUCT BUG | 19 targets under 48 dp on the four screens, the same ones as discovery run 47615556303: Open menu 40x41, Display options 32x33, Inbox menu 36x33, Close 36x32, the add dialog's chips 38x38, Open Upcoming 98x18, Close the day 126x32. Font scale 2.0 keeps the primary actions inside the display. | counted run 2 as second evidence; then finding file and stop S1 (D16)                  |
| STATE-001     | SUSPECTED PRODUCT BUG | after `user_rotation=1` the add dialog is still open but its field is empty (hint only, `text=""`, dump 027-after-rotation.xml); the same in discovery run 47615556303 (dump 014).                                                                                                                   | counted run 2 as second evidence; then finding file and stop S1                        |
| MASVS-002     | TEST BUG              | the path works up to "Set up encryption"; with the keyboard up the form is longer than the viewport and only the first password field is in the page source.                                                                                                                                         | type the first field, scroll until the second is exposed; scroll to the buttons        |
| VIS baselines | D15                   | candidates committed as baselines under tests/lane-opentodo/baselines/ (light-inbox, light-today, dark-inbox, dark-today); the next run compares.                                                                                                                                                    | compare in counted run 2                                                               |

Per-case red counts after run 1: A11Y-001 1, A11Y-002 1, STATE-001 1, MASVS-002 1.

## Counted run 2 (47617296948, head 97c1345): per case

Green: masvs 3/3; NET-001, NET-002, STATE-002, RACE-001, RACE-002; A11Y-001 (the container rule fixed the test bug); A11Y-003 (light and dark); VIS-001 and VIS-002
now compare with the committed baselines (diff 0.00000 for all four pictures, run-to-run noise 0.00000, so the 0.5% noise and 2% diff limits stay as started).

| Case      | Label                     | Evidence and root cause                                                                                                                                                                | Next step                                       |
| --------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| A11Y-002  | PRODUCT BUG (P3-OT-BUG-1) | the same 19 targets under 48 dp as discovery and run 1 (finding file docs/findings/P3-OT-BUG-1-opentodo-touch-targets-under-48-dp.md)                                                  | stop S1: the owner rules on the allowlist (D16) |
| STATE-001 | PRODUCT BUG (P3-OT-BUG-2) | the field is empty after rotation, as in discovery and run 1 (docs/findings/P3-OT-BUG-2-opentodo-quick-add-text-lost-on-rotation.md)                                                   | stop S1: the owner rules on `expectedDefect`    |
| MASVS-002 | TEST BUG (proven)         | the checkbox was not found: the failure dump shows the "Search and commands" dialog open. My scroll swipe started at y=380, on the bottom bar the keyboard had lifted to y 360 to 420. | swipe from y=320 to 170, above the bar          |

Per-case red counts after run 2: A11Y-001 1 (fixed), A11Y-002 2, STATE-001 2, MASVS-002 2. MASVS-002 gets a third try for the proven cause above.

## Counted run 3 (47618080559, head 1cf263a): per case

Green: masvs 3/3; NET-001, NET-002, STATE-002, RACE-001, RACE-002; A11Y-001; A11Y-003; VIS-001 and VIS-002 (compare with the baselines).
Red: A11Y-002 (3rd red, the same 19 targets, P3-OT-BUG-1), STATE-001 (3rd red, P3-OT-BUG-2), MASVS-002.

MASVS-002 got further: both passphrase fields were typed (the scroll above the bottom bar worked) and the failure dump
(`failure-turns-encryption-on-…/page-source.xml`) still shows the passphrase form with the "Next" button after the click; the next
step ("acknowledgement checkbox") never appeared in 60 s. No proven root cause (not the selector, not the scroll, not the passphrase length): this is
the third red of the case, so it becomes PARTIAL. The spec stays in the repo, out of its suite, when the lane is finished; the README row and a BACKLOG
line follow (D12).

Counted runs used: 3 of 5. Extra docs pushes: 0 of 2.

## Ruling applied (before counted run 4)

- STATE-001 / P3-OT-BUG-2: code path found in v1.11.0 and unchanged on upstream main (`Popover.tsx` `useWide()` breakpoint, two portal trees, `QuickAdd` local `useState`). Labelled PRODUCT BUG under `expectDefect`; guards (dialog open, no crash, no 5xx) outside the wrapper.
- A11Y-002 / P3-OT-BUG-1: the touch area equals the reported bounds (WebView, no `TouchDelegate`, no clickable parent). Under 24 dp is the PRODUCT BUG under `expectDefect`; 24 to 48 dp are observations with no wrapper; the font-scale half is its own green test.
- MASVS-002: PARTIAL, parked in `tests/lane-opentodo/lane2/partial/`; last screen is the passphrase form after "Next"; the `ot-l2-enc` job was removed in its own commit.
- FILE-001: green (single URI only). Reason: `am` can send only one URI extra, so the 100-image part cannot be driven. It is an environment limit, not a cut (same as IDOR-003).
- Neither bug is reported upstream.

## Ruling 2 applied (counted run 5)

- P3-OT-BUG-1 is withdrawn: the only control under 24 dp, Today "Open Upcoming" 98x18, passes the WCAG 2.5.8 spacing exception (run 47620862443 log). The ID is not reused.
- A11Y-002 now asserts, with no wrapper, that no control is under 24 dp without the exception; the font-scale 2.0 assertion is unchanged; 24 to 48 dp stay `OBSERVATION` lines. The finding file is now `docs/findings/P3-OT-OBS-1-opentodo-touch-targets.md` (measurements, exception result, pointer caveat).
- The `expectDefect` entry for BUG-1 and its inversion-test reference are removed; the BUG-2 entries stay.
- Expected failure shown in 5 runs: P3-OT-BUG-2 (47615556303, 47616476964, 47617296948, 47618080559, 47620862443).

## Re-run record for run 47622089882 (closeout note)

- Attempts 2, 3, 4, 5 and 7: green (5 of 5, confirmed by the owner). Attempt 6 is the void below; attempt 1 was the original run.
- Void attempt (below) is job 146007178173, attempt 6 (the earlier "re-run 2" label was a numbering error, one event).
- Re-run 2: **void, infrastructure fault** (ruling S3, option a). Job `p3-ot-l2-ui`, job id 146007178173. In all 7 cases the app stayed on the setup screen before any case logic ran: the page source after "Connect anyway" shows the address `http://10.0.2.2:18082`, the home-network warning and "No connection. The first start needs the network; this screen tries again when it's back." The sign-in screen never appeared in 60 s per case. In the green attempt the sign-in screen appeared 145 ms after the click. The other 11 jobs of the same run were green, including 5 other OpenTodo jobs on the same proxy path. No label; no code change.
- Count: 1 green, 1 void, 4 more green needed. If the same no-connection setup screen appears in another re-run, one push adds a bounded emulator-side probe of `10.0.2.2:18082` with a labelled error and a proxy-entry dump, with no label until a run proves the cause.

## Final state (owner re-runs complete)

Run 47622089882 on head d96b0e1: 5 of 5 whole-run re-runs green (attempts 2, 3, 4, 5, 7), attempt 6 void (infrastructure, owner ruling a). Option (b) was not triggered. Expected failure P3-OT-BUG-2 is shown in 5 CI runs: 47615556303, 47616476964, 47617296948, 47618080559, 47622089882. P3-OT-BUG-1 is withdrawn (P3-OT-OBS-1).
