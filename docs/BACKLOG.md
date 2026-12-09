# Backlog

Open items that were deferred. Each line says where it came from and what "done" means.

- **Retry Element X (P3-EX-BUG-001).** `P3-EX-SMOKE-001` is blocked by [P3-EX-BUG-001](findings/P3-EX-BUG-001-element-x-main-thread-hang-after-login.md).
  Retry when upstream fixes the hang, or on a newer Element X release (new pin in `apps/pins.json`). Restore the
  `p3-ex-smoke` job from commit `cdd71d8`, keeping `SYNAPSE_PUBLIC_BASEURL=https://10.0.2.2:8448` on its harness step,
  and check the selectors again against the new release. **Done when** the case has its green runs and is in the README
  pass table, or the owner closes the lane.
- **Correct the artefact spike evidence.** `docs/evidence/p3-spike-v2.md` says SP-7 passed with four stable screens
  (home, viewer, editor, settings). The dumps of spike run 47050922498 show the "home" and "settings" screens were the
  Welcome screen and the "viewer" was the "This one won't open" refusal screen (see `docs/evidence/p3-af-smoke.md`).
  Proposed PR title: `docs: correct the artefact spike evidence`. **Done when** the Artefact section no longer claims a
  viewer or editor screen was seen.
- **Add a Downloads fallback to the artefact picker route.** `P3-AF-SMOKE-001` takes the fixture from DocumentsUI Recent
  and fails with "fixture not in DocumentsUI Recent" when it is not there; the Downloads route was never observed.
  Proposed PR title: `test: add a downloads fallback to the artefact picker route`. **Done when** a discovery run has
  shown the picker's Downloads navigation on this image, with dumps, and the spec uses it only after that evidence.
- **Report P3-AF-BUG-001 and P3-AF-BUG-002 upstream** (`Chethan616/Artefact`). Neither is reported; both findings carry the evidence and the code path
  ([P3-AF-BUG-001](findings/P3-AF-BUG-001-docx-inflation-memory-kill.md), [P3-AF-BUG-002](findings/P3-AF-BUG-002-double-export-two-files.md)).
  **Done when** the owner has filed them, or closed the lane.
- **Re-check the known-bug tests on a newer Artefact release.** `P3-AF-FILE-002` (64 MiB) and `P3-AF-RACE-001` fail with `DefectGone` the day the bug is
  fixed. **Done when** a new pin shows them failing that way and the markers are removed.
- **A 16 MiB inflation control was removed** (owner ruling): its open time has a heavy tail (24 to 29 s, once more than 59 s, 1.7 GB RES). The 8 MiB control
  stays (11.1 to 11.4 s). **Done when** a decision is made whether a mid-size control between 8 and 64 MiB is wanted.
- **`Save as` HTML writes `<title>.html.pdf` with HTML content** (observed in discovery run 47614760435, g1b: 533 bytes starting `<!DO`). Not a case; an observation to
  look at. **Done when** it is reported or ruled a non-issue.
- **Share the artefact open route between the smoke and the case specs.** Proposed PR title: `refactor: share the artefact open route between the smoke and the case specs`.
  **Done when** the smoke and `src/mobile/artefact/open.ts` use one route.
- **Read the crash and events log buffers in the artefact smoke.** The Appium page-source polling floods the main buffer (run 47578704451). Proposed PR title:
  `test: read the crash and events log buffers in the artefact smoke`. **Done when** the smoke's crash classifier reads those buffers.
- **OpenTodo lane 1 partial cases.** `P3-OT-SESS-003` and `P3-OT-IDOR-002` are PARTIAL (specs in
  `tests/lane-opentodo/lane1/partial/`, outside every suite; evidence runs in `docs/evidence/p3-ot-lane1.md`). SESS-003
  needs an oracle that tells a wipe from a kept copy (the revoked notice on the sign-in page, or a leveldb flush) and a
  way to ask the status route without a cold start. IDOR-002 needs a Today-view selector that the accessibility tree
  exposes (or a Search-based route). Proposed PR title: `test(opentodo): finish the partial lane 1 cases`.
  **Done when** both are green in two runs.
- **IndexedDB log residue after the revoked-device wipe.** After sign out everywhere or a deactivation the sign-in form
  shows, yet the sentinel stays in `IndexedDB/http_10.0.2.2_18082.indexeddb.leveldb/000003.log` for over 60 s (runs
  47574727281, 47575841888). The app clears with Dexie `clear()`; whether the log is later compacted is not known. Proposed
  PR title: `test(opentodo): check the leveldb log after a compaction`. **Done when** a run shows the log after a
  compaction, and the finding is either closed or filed as a product bug.
- **IDOR-003 app-side link list.** No path to the app's public-link list was found; only the REST half is asserted.
- **Smoke oracle gap.** Proposed PR title: `test(opentodo): assert the rest session oracle in the smoke`.
- **Widgets were not placed (decision D14).** The widget oracle in SESS-001 only logs appwidget lines.
- **MASVS-002 (parked, PARTIAL).** In the encryption setup, the passphrase form with both fields filled does not advance after "Next" (runs
  47616476964, 47617296948, 47618080559; no root cause). Open question: product or test. Spec: `tests/lane-opentodo/lane2/partial/enc.spec.ts`.
  Proposed PR title: `test(opentodo): finish the encryption setup case`. **Done when** the acknowledgement step is reached in two runs.
- **FILE-001, 100-image share.** `am` sends one URI extra only, so only a single URI is covered. A multi-URI share needs another route.
- **A11Y-002 pointer type.** Check whether the emulator's WebView matches `pointer: coarse` (log `input devices:` shows touch devices only); if not, the 44 px CSS minimums do not apply here and the 24 to 48 dp observations may differ on a phone.
- **P3-OT-BUG-2** is not reported upstream; the maintainer decides. P3-OT-BUG-1 is withdrawn (observation file P3-OT-OBS-1).
- **Readiness preflight for every OpenTodo job.** Before the first case, probe `10.0.2.2:18082` from the emulator (bounded, labelled error) and keep the fault proxy's request log (method, path, status, timing only) in the artifacts. Re-run 2 of run 47622089882 showed the setup screen "No connection" in all 7 cases of one job, and the artifacts could not say whether the emulator route or the proxy upstream failed. Proposed PR title: `test(opentodo): add an emulator-to-proxy readiness preflight`. Its own small PR after lane 2 merges. **Done when** a failed route is a labelled void attempt with the proxy log attached.
- **Bitwarden 429 message.** While the login rate limit answers 429, the app shows "This is not a recognized Bitwarden
  server" (run 47617228417). It is pinned in `P3-BW-SESS-003`. **Done when** the owner decides whether it is a product
  finding to file, or accepts it.
- **Intermittent crash after the page tap for the Artefact `Add text` box (P3-AF-STATE-001, 3 of about 28 runs: 47615716393, 47644013449, 47644622243).** `IllegalStateException: Underflow in restore - more restores than saves` at
  `Canvas.restore` on the main thread, in a Compose draw pass (`run/events-crash-state-001.txt`, same stack in all three, within a second of the tap; docs/evidence/p3-af-lane2.md). Flaky, so no `expectedDefect()`. **Done when** the owner rules it a finding and
  files it, or a repeat run shows a cause (a root cause in the app, or the emulator's swiftshader GPU path).
- **P3-AF-STATE-002's kill step** was a TEST BUG in counted run 5 and is fixed in the owner-approved extra push (a polled `am kill` then `pidof`, up to 15 s). **Done when** it is green in the owner's re-runs.
- **Bitwarden clipboard sensitive flag and log out.** `P3-BW-MASVS-005` cannot read the clip's sensitive flag (`dumpsys
clipboard` prints nothing on this image) and `P3-BW-MASVS-003` did not exercise log out (no dump shows a Log out
  entry). **Done when** a run shows a way to read the clip description on API 34, and the account menu's Log out entry in
  a dump, and the two cases assert them.
- **The in-app link list (`openLink`) was never run.** The lane 3 link rows reach `tapLink` and `answerLink` through the PDF page; the in-app list (`AppViewModel.kt:548` `openLink` at the pinned tag, which starts `mailto` and `tel` at once and asks for `http` and `https`) has no proven UI route, so it is not covered. Proposed PR title: `test(artefact): cover the in-app link list`. **Done when** a discovery run shows the UI route with dumps, and a counted run covers it, or the owner closes the item.
- **LEAK-001's Remove password control was not reached.** The `Remove password` tab matched twice, so the control in `af-l3-leak` is a plain print. The Remove password flow (`AppViewModel.kt:2429`) is the control the plan named. Proposed PR title: `test(artefact): reach the remove password control for the leak case`. **Done when** two counted runs show the flow leaves no `out-*` copy (or the flow's own finding), with its dumps.
- **Report P3-AF-BUG-004, P3-AF-BUG-005 and P3-AF-FIND-002 upstream** (`Chethan616/Artefact`). None is reported; all three findings carry the evidence and the source lines ([BUG-004](findings/P3-AF-BUG-004-pdf-link-taps-skip-the-scheme-allow-list.md), [BUG-005](findings/P3-AF-BUG-005-print-leaves-an-unlocked-copy-in-cache.md), [FIND-002](findings/P3-AF-FIND-002-no-data-extraction-rules.md)). **Done when** the maintainer has filed them, or closed the item.
- **CLAUDE.md wording of the discovery-job exception.** The rule ties the temporary discovery job to the Element X and OpenTodo rebuild; lane 3 used it for the Artefact link and print probes, by the precedent of lanes 1 and 2. Proposed PR title: `docs: widen the artefact discovery-job exception in claude.md`. **Done when** the maintainer rewords the line or confirms the current wording. This item does not edit CLAUDE.md.
- **Over-exported or unused lane 3 helpers.** Left in place: `scrollableOver` (`src/mobile/artefact/tools-tabs.ts`), `scrubbedNote` (`src/mobile/artefact/protect.ts`), `LINK_FIXTURE_NAME` (`src/fixtures/artefact-links.ts`), `saveBytes` (`tests/lane-artefact/lane3/support.ts`), and the `LABEL_*`, `PRINT_SPOOLER` and `PROTECTED_SUFFIX` exports of `tests/lane-artefact/lane3/protect-support.ts`. Proposed PR title: `refactor(artefact): remove unused lane 3 exports`. **Done when** each is either used by a spec or helper that is run, or removed, and `npm run check` is green.
- **Verify the cleanup of the app's `_protected` copies.** The app writes `<title>_protected.pdf` copies in Downloads. The shared check for QA-owned names, `isQaOwnedName` (`src/mobile/artefact/sentinel.ts`, line 31), has a regex at line 34 that allows underscores, so the reading that it skips such names is not confirmed by the code. Whether the final sweep removes these copies is not shown by a run in this lane. Proposed PR title: `test(artefact): check the final sweep removes the protected copies`. **Done when** a run shows the copies gone after `after`, with the sweep's own output.
- **Two non-PR flakes, seen in the same window.** `af-l1-file-big` (PR 24, head `15720c1`, run 47677477908) failed on attempt 1 with a socket hang up in the 64 MiB known-bug area, and was green on attempt 2. `p3-bw-l2-masvs` (run 47675576725) failed on attempt 1 with MASVS-003's vault title not ready within 30 s, and was green on attempt 2. Neither is lane 3. **Done when** the owner rules each a finding or a test fix, with a rate from the run history.
- **Corrections to the harder-case list from phase 0.** The source check in [docs/evidence/p3-x-phase0.md](evidence/p3-x-phase0.md) (section c) lists corrections to the case list. Items 1, 5 and 8 (the Artefact points this lane uses: `document_url` at `lib.rs:146`, the `bmgr` enable, the allow-list constant) are applied in the source table of the lane 3 plan. Items 2 to 4, 6, 7, 9 and 10 are for other cases and were not checked in this lane. Proposed PR title: `docs: apply the phase 0 corrections to the case list`. **Done when** each item is applied in the case list or recorded as rejected.

- **Report P3-AF-BUG-006, P3-AF-BUG-007, P3-AF-BUG-008, P3-AF-FIND-003 and P3-AF-FIND-004 upstream** (`Chethan616/Artefact`). None is reported; each finding carries its evidence and source lines ([BUG-006](findings/P3-AF-BUG-006-quick-preview-copies-and-opens-a-path-outside-its-folder.md), [BUG-007](findings/P3-AF-BUG-007-a-document-script-that-doubles-a-string-exhausts-memory-and-kills-the-app.md), [BUG-008](findings/P3-AF-BUG-008-hostile-opml-keeps-the-mind-map-parser-busy-for-minutes.md), [FIND-003](findings/P3-AF-FIND-003-copied-pdf-text-carries-no-sensitive-clip-flag.md), [FIND-004](findings/P3-AF-FIND-004-an-oversized-office-part-is-not-refused.md)). **Done when** the maintainer has filed them, or closed the item.
- **Save write-back for the in-place file (P3-AF-INTENT-001 row (a)).** Open: the row checks that a file inside `files/` opens in place, not that Save writes back to it. An edit route with proven labels is needed (the viewer's Comment or Edit tool with a same-step dump). **Done when** the row checks the planted file's sha before and after a Save.
- **Notes route for the OPML burn (P3-AF-REDOS-001).** Open: the burn was measured through "Open with" only. Placing the file under the notes folder and opening the Notes tab, and the app's own picker import for notes, were not attempted (no proven labels). **Done when** one of them is measured with the same CPU rule.
- **Eight MiB refusal screen as a detector.** Open: the refusal screen ("This file isn't a mind map outline (OPML).") is used only as a guard row; it is not yet a general detector of "refused" for the OPML rows. **Done when** the rows use it.
- **Burn after Close (P3-AF-REDOS-001).** Open: the spec measures the burn 5, 10 and 20 s after the preview's Close is tapped, and records it without an assertion. **Done when** the maintainer decides whether a burn after leaving the preview is part of the oracle.
- **Document JavaScript: the error assertion (P3-AF-PDFJS-001).** Open: "an error is shown rather than a hang" is recorded (form-script error lines, alert text), not asserted, for variants (b) and (d). **Done when** the maintainer decides the assertion, and the rows are updated.
- **Read Aloud notification on a locked phone (P3-AF-LEAK-002 b).** Environment gap: no TTS engine on this image (`docs/evidence/p3-x-phase0.md` sections b and d). **Done when** an image with a TTS engine is used.
- **Retry policy for adb after the device recovers (lane 4 PDFJS).** Open: a run in which the app is killed and adbd is starved fails the post-press probes by name, without a retry. The decision on a retry after the device recovers is the maintainer's.
