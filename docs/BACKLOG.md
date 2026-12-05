# Backlog

Open items that were deferred. Each line says where it came from and what "done" means.

- **Retry Element X (P3-EX-BUG-001).** `P3-EX-SMOKE-001` is blocked by [P3-EX-BUG-001](findings/P3-EX-BUG-001-element-x-main-thread-hang-after-login.md).
  Retry when upstream fixes the hang, or on a newer Element X release (new pin in `apps/pins.json`). Restore the
  `p3-ex-smoke` job from commit `cdd71d8`, keeping `SYNAPSE_PUBLIC_BASEURL=https://10.0.2.2:8448` on its harness step,
  and check the selectors again against the new release. **Done when** the case has its green runs and is in the README
  pass table, or the owner closes the lane.
- **`adb root` in the device preparation (void attempt).** In run 47547219586 attempt 1, `adb root` failed while adbd
  was restarting, about 5 s after the emulator reported booted, and the smoke stopped before launching the app. The adb
  error text was not kept. The bounded-retry helper now exists (`src/mobile/root.ts`, `ensureAdbRoot`) and the Artefact lane uses it; wiring it for Element X is still open. **Done when** the preparation keeps the error and
  retries that one call a bounded number of times, checking `adb shell id`, with a unit test; needed before the Element X
  job returns.
- **Correct the artefact spike evidence.** `docs/evidence/p3-spike-v2.md` says SP-7 passed with four stable screens
  (home, viewer, editor, settings). The dumps of spike run 47050922498 show the "home" and "settings" screens were the
  Welcome screen and the "viewer" was the "This one won't open" refusal screen (see `docs/evidence/p3-af-smoke.md`).
  Proposed PR title: `docs: correct the artefact spike evidence`. **Done when** the Artefact section no longer claims a
  viewer or editor screen was seen.
- **Add a Downloads fallback to the artefact picker route.** `P3-AF-SMOKE-001` takes the fixture from DocumentsUI Recent
  and fails with "fixture not in DocumentsUI Recent" when it is not there; the Downloads route was never observed.
  Proposed PR title: `test: add a downloads fallback to the artefact picker route`. **Done when** a discovery run has
  shown the picker's Downloads navigation on this image, with dumps, and the spec uses it only after that evidence.
