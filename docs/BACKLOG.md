# Backlog

Open items that were deferred. Each line says where it came from and what "done" means.

- **Retry Element X (PD-1).** `P3-EX-SMOKE-001` is blocked by [PD-1](findings/PD-1-element-x-main-thread-hang-after-login.md).
  Retry when upstream fixes the hang, or on a newer Element X release (new pin in `apps/pins.json`). Restore the
  `p3-ex-smoke` job from commit `cdd71d8`, keeping `SYNAPSE_PUBLIC_BASEURL=https://10.0.2.2:8448` on its harness step,
  and check the selectors again against the new release. **Done when** the case has its green runs and is in the README
  pass table, or the owner closes the lane.
- **`adb root` in the device preparation (void attempt).** In run 47547219586 attempt 1, `adb root` failed while adbd
  was restarting, about 5 s after the emulator reported booted, and the smoke stopped before launching the app. The adb
  error text was not kept. The call is only on the Element X path today. **Done when** the preparation keeps the error and
  retries that one call a bounded number of times, checking `adb shell id`, with a unit test; needed before the Element X
  job returns.
