# Probe notes (never merged)

Push 1 (this push): lanes ot, af, ex from `probe/lanes.json`, which is 3 of 5 lane-runs (OT 1 of 2, AF 1 of 1, EX 1 of 2).
Why: plan v2 section 2.B4 sets push 1 as the first look at all three lanes. The push is a real commit, not an empty one.

## Push 2: probe fixes after run 47049995751 (diagnostic, not a verdict)

Run 1 verdicts that were wrong or overstated, and the fix:

- OT SP-1: the signer regex required "Signer #1 certificate", but apksigner prints "V2 Signer: certificate SHA-256 digest:". The digest did match the documented signer ff2eacdf. Regex fixed; the launch output (am start, resumed activity) is now recorded so the launch failure can be read from facts.
- EX SP-10: the "Sign in manually" TextView is clickable="false" inside a clickable parent. The old matcher required clickable, so the probe never tapped and the welcome screen counted as a pass. Matching is by text now, and the pass rule also requires the welcome screen to be gone.
- EX SP-14: no link resolved to the app (opensInApp false for all three), and the screenshots show the same home screen. Verdict is PARTIAL unless every link opens in the app.
- AF SP-6: the app showed "This one won't open" (EACCES on sdcard) for the intents. These are now counted as refused, so the verdict is PARTIAL, not PASS.

Lane budget: push 1 used one run each in OT, AF and EX (3 of 5 lane-runs). Push 2 uses the remaining OT and EX runs (5 of 5). AF gets no further run.
