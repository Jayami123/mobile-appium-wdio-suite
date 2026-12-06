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
- **A11Y-002 pointer type.** Check whether the emulator reports a coarse pointer (log `input devices:`); if not, the 44 px CSS minimums do
  not apply here and the under-24 dp finding may be environmental. Check the WCAG 2.5.8 spacing exception for "Open Upcoming" (98x18) before reporting upstream.
- **P3-OT-BUG-1 and P3-OT-BUG-2** are not reported upstream; the maintainer decides.
