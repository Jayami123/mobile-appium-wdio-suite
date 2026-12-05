# Backlog

Open items that were deferred. Each line says where it came from and what "done" means.

- **Retry Element X (P3-EX-BUG-001).** `P3-EX-SMOKE-001` is blocked by [P3-EX-BUG-001](findings/P3-EX-BUG-001-element-x-main-thread-hang-after-login.md).
  Retry when upstream fixes the hang, or on a newer Element X release (new pin in `apps/pins.json`). Restore the
  `p3-ex-smoke` job from commit `cdd71d8`, keeping `SYNAPSE_PUBLIC_BASEURL=https://10.0.2.2:8448` on its harness step,
  and check the selectors again against the new release. **Done when** the case has its green runs and is in the README
  pass table, or the owner closes the lane.
