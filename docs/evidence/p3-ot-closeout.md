# P3 OpenTodo closeout

Scope: OpenTodo only (plan v2, 28 cases, lane 1 PR #13 and lane 2 PR #17, both merged). Backend `qa-portfolio-harness` v0.6.16, OpenTodo Android v1.11.0, unmodified APK.

## Result

25 of 28 cases pass: 23 green, 2 green with a stated limit (IDOR-003 REST half only, FILE-001 single URI only), and STATE-001 green as the expected failure of P3-OT-BUG-2. 3 are PARTIAL (SESS-003, IDOR-002, MASVS-002). No case is skipped silently. Each id appears once.

| #   | Case            | Result                                                 | Runs                                                                                                          | Note                                                                           |
| --- | --------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 1   | P3-OT-SMOKE-001 | green                                                  | 47493519940, 47494056503                                                                                      | lane 0 / smoke                                                                 |
| 2   | P3-OT-SMOKE-002 | green                                                  | 47578157011 (5-of-5 on d185412)                                                                               | lane 1                                                                         |
| 3   | P3-OT-SMOKE-003 | green                                                  | 47578157011 (5-of-5 on d185412)                                                                               | lane 1                                                                         |
| 4   | P3-OT-SESS-001  | green                                                  | 47578157011 (5-of-5 on d185412)                                                                               | IndexedDB log residue is an observation, on BACKLOG                            |
| 5   | P3-OT-SESS-002  | green                                                  | 47578157011 (5-of-5 on d185412)                                                                               |                                                                                |
| 6   | P3-OT-SESS-003  | PARTIAL                                                | none (red runs 47574727281, 47575841888, 47576652792)                                                         | the wipe oracle cannot tell a wipe from a kept copy; BACKLOG                   |
| 7   | P3-OT-SESS-004  | green                                                  | 47578157011 (5-of-5 on d185412)                                                                               |                                                                                |
| 8   | P3-OT-SESS-005  | green                                                  | 47578157011 (5-of-5 on d185412)                                                                               |                                                                                |
| 9   | P3-OT-IDOR-001  | green                                                  | 47578157011 (5-of-5 on d185412)                                                                               |                                                                                |
| 10  | P3-OT-IDOR-002  | PARTIAL                                                | none (red runs 47573901608, 47574727281, 47575841888)                                                         | the Today row is not exposed in page-source; BACKLOG                           |
| 11  | P3-OT-IDOR-003  | green (REST half only)                                 | 47578157011 (5-of-5 on d185412)                                                                               | app-side link list not found; BACKLOG                                          |
| 12  | P3-OT-LINK-001  | green                                                  | 47578157011 (5-of-5 on d185412)                                                                               |                                                                                |
| 13  | P3-OT-LINK-002  | green                                                  | 47578157011 (5-of-5 on d185412)                                                                               |                                                                                |
| 14  | P3-OT-MASVS-001 | green                                                  | 47622089882 (5-of-5, 1 void)                                                                                  |                                                                                |
| 15  | P3-OT-MASVS-002 | PARTIAL                                                | none (red runs 47616476964, 47617296948, 47618080559)                                                         | Next does not advance on the passphrase form; product or test is open; BACKLOG |
| 16  | P3-OT-MASVS-003 | green                                                  | 47622089882 (5-of-5, 1 void)                                                                                  |                                                                                |
| 17  | P3-OT-FILE-001  | green (single URI only)                                | 47622089882 (5-of-5, 1 void)                                                                                  | `am` sends one URI extra, so the 100-image part cannot be driven; BACKLOG      |
| 18  | P3-OT-NET-001   | green                                                  | 47622089882 (5-of-5, 1 void)                                                                                  |                                                                                |
| 19  | P3-OT-NET-002   | green                                                  | 47622089882 (5-of-5, 1 void)                                                                                  |                                                                                |
| 20  | P3-OT-STATE-001 | green as expected failure of P3-OT-BUG-2 (PRODUCT BUG) | 47622089882 (5-of-5, 1 void); defect shown in 47615556303, 47616476964, 47617296948, 47618080559, 47622089882 | not reported upstream; the maintainer decides                                  |
| 21  | P3-OT-STATE-002 | green                                                  | 47622089882 (5-of-5, 1 void)                                                                                  |                                                                                |
| 22  | P3-OT-RACE-001  | green                                                  | 47622089882 (5-of-5, 1 void)                                                                                  |                                                                                |
| 23  | P3-OT-RACE-002  | green                                                  | 47622089882 (5-of-5, 1 void)                                                                                  |                                                                                |
| 24  | P3-OT-A11Y-001  | green                                                  | 47622089882 (5-of-5, 1 void)                                                                                  |                                                                                |
| 25  | P3-OT-A11Y-002  | green, no wrapper                                      | 47622089882 (5-of-5, 1 void)                                                                                  | P3-OT-BUG-1 withdrawn; 24 to 48 dp are observations (P3-OT-OBS-1)              |
| 26  | P3-OT-A11Y-003  | green                                                  | 47622089882 (5-of-5, 1 void)                                                                                  |                                                                                |
| 27  | P3-OT-VIS-001   | green                                                  | 47622089882 (5-of-5, 1 void)                                                                                  |                                                                                |
| 28  | P3-OT-VIS-002   | green                                                  | 47622089882 (5-of-5, 1 void)                                                                                  |                                                                                |

## Labels

- **PRODUCT BUG P3-OT-BUG-2** ([finding](findings/P3-OT-BUG-2-opentodo-quick-add-text-lost-on-rotation.md)): the quick-add text is lost on rotation. Code path in the pinned source, unchanged on upstream main. Shown in 5 CI runs: 47615556303, 47616476964, 47617296948, 47618080559, 47622089882. Not reported upstream.
- **P3-OT-BUG-1 withdrawn**: the only control under 24 dp passes the WCAG 2.5.8 spacing exception. The ID is not reused. Measurements are in [P3-OT-OBS-1](findings/P3-OT-OBS-1-opentodo-touch-targets.md).
- **Observation**: IndexedDB log residue after the revoked-device wipe (SESS-001), on BACKLOG.

## Re-runs

- Lane 1: run 47578157011, 5-of-5 on d185412.
- Lane 2: run 47622089882 on d96b0e1, 5-of-5 whole-run re-runs (attempts 2, 3, 4, 5, 7). Attempt 6 is void: infrastructure fault, job 146007178173, the setup screen showed "No connection" in all 7 cases of `p3-ot-l2-ui` before any case logic ran; the sign-in screen appeared 145 ms after the click in a green attempt. No label, no code change.
- Merged head 1318a25: run 47637795867 green on attempt 2 after the owner re-ran one Artefact job (`af-l1-kill`) that failed on main code outside this lane.

## Open (see `BACKLOG.md`)

SESS-003 and IDOR-002 oracles; MASVS-002 (product or test); IDOR-003 app-side link list; FILE-001 100-image share; IndexedDB residue; A11Y pointer type (does the WebView match `pointer: coarse`); readiness preflight for every OpenTodo job (emulator-to-proxy probe plus proxy log in artifacts), as its own small PR; reporting P3-OT-BUG-2 upstream.

## Budget

Lane 2: 1 discovery run, 5 of 5 counted runs, 2 of 2 extra docs pushes.
