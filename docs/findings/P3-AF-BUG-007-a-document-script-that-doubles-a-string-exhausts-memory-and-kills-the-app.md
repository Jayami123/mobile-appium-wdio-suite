# P3-AF-BUG-007: a document script that doubles a string exhausts memory and kills the app

- **Label:** PRODUCT BUG (proposed). Not reported upstream; the maintainer decides. Severity is the maintainer's call: a button press in an untrusted PDF takes the app down and starves the device.
- **Case:** `P3-AF-PDFJS-001`, variant (a): `var s = 'x'; for (var i = 0; i < 40; i++) s += s;`. Variants (b), (c), (d), (e) and the positive control are not part of this finding.
- **Version:** Artefact v3.0.0-beta.11, the pinned APK. Android emulator API 34 x86_64, the fixture build of the control package.
- **Evidence:** discovery job `p3-af-l4-disc-c` of run 47752750181 (the first observation); the spec `p3-af-l4-pdfjs-a` of run 47756981846 (the second observation, red on the same oracle). Both runs: the app process is killed by the low memory killer.

## What was observed

- The form opens as a viewer; the button is pressed at the screenshot-measured point (a logged deviation). After the press the app process is gone: `pidof` returns nothing, and `dumpsys meminfo` has no process to report.
- logcat carries `lowmemorykiller: Kill 'com.chethan616.clearpdf' (<pid>) ... to free 3426268kB rss ... reason: min watermark is breached and swap is low`.
- The killer had already killed background processes (keychain, music, sdksetup) before the app.
- No ANR line for the app in the discovery log. The app did not report an error on screen.

The same route ran the other scripts and left the process alive: (b) nested arrays, (c) the regex, (d) a 250 KiB script and (e) `launchURL` (see the pdfjs-pre and pdfjs-c results of run 47756981846). The positive control (a benign `app.alert`) showed its alert in the same route, so the press does run the script.

## Source reading

- `engine/crates/js/src/lib.rs:223-230` `Limits`: 1,000,000 loop iterations and a recursion depth of 256. No memory limit and no string length limit in the struct.
- `lib.rs:1500` the script is at most 256 KiB, and `:1516` the script thread has a 1 GiB stack. Neither bounds the heap.
- The string doubling needs no loop beyond 40 iterations: the heap grows by a factor of two each time, 2^40 characters at the end. The loop limit (1,000,000) is never reached; the heap runs out first.

## Impact (honest)

- A document with a button can take the app down on a press. On a phone with little free memory the system kills other apps too. The user sees the app disappear, not an error.
- The form must be opened by the user and the button pressed. That is a real trust boundary (forms from outside the organisation), but it is not a remote code path.

## Suggested fix (for the maintainer)

- Put a bound on the heap or the string length the engine can produce (for example, refuse a string concatenation that passes a fixed size), and return an error to the app.

## Not claimed

- Not verified: the exact memory threshold, and whether the same happens on a device with more RAM.
- Not verified: the outcome on a second run after a restart. The two observations are discovery run 47752750181 and spec run 47756981846.
