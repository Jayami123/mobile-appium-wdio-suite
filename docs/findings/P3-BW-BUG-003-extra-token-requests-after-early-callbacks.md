# P3-BW-BUG-003: extra token requests after early callbacks (replay not proven)

- **Label:** PRODUCT BUG candidate, proposed. The observation is real on this build; the cause is NOT proven. Not reported upstream; the maintainer decides.
- **Case:** `P3-BW-INTENT-001` (lane 3, plausible finding: "a callback sent early is replayed into a later 2FA login").
- **Version:** Bitwarden Android 2026.11.1, the pinned APK (bw-android `9468d84039b8`). Android emulator API 34 x86_64. Vaultwarden 1.37.5 (harness v0.6.17).

## Honest wording

The finding is: **extra token requests after early callbacks; replay not proven.** The request bodies are not observable from the harness (Vaultwarden logs the route and the status, not the form). So the run does not show which value any extra request carried. The app's own alert is the only body-level evidence, and it is about a non-numeric value in the code field; it does not say that the value was sent to the server.

## Oracle (from the case list, with the app's own evidence added)

- Control (nothing sent first): exactly one `/identity/connect/token` request (the password grant, 400 two-factor required) until a code is typed, and the two-step code field is empty.
- Attack (YubiKey-shaped token, Duo code/state link, WebAuthn link sent through the fixture sender before the login): still exactly one token request, and no non-numeric value is refused in the two-step field.
- A hit is a product bug only if the extra request carries the early value; that is not shown.

## What was observed

| Run         | Job                                              | Control                           | Attack                                                                                                                                                                                       |
| ----------- | ------------------------------------------------ | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 48072473755 | `p3-bw-l3-disc-a` (discovery)                    | 1 token request, 400; field empty | 4 token requests (400, 400, 400, 400); the two-step screen is covered by an error alert "TOTP code is not a number"; the app process stays alive; the sender's three starts report `started` |
| 48078863132 | `p3-bw-l3-intent-001` (the spec's own first run) | 1 token request, 400              | 4 token requests (400, 400, 400, 400); the attack assertion is red; the same screen state                                                                                                    |

- Vaultwarden request times in run 48072473755: the control at 14:05:11 (one request); the attack at 14:05:48.389, .567, and two at .716. All 400.
- The SSO callback sent the same way gives one token request in run 48078863132 (the SSO control stays green).
- Logcat: no `FATAL EXCEPTION` in the attack window of either run. `MainActivity` is the focused window.

## What this does not establish

- Which request carried the YubiKey token, the Duo value or the WebAuthn value, or whether any extra request carried a code at all.
- Whether the three extra requests come from the early callbacks or from the app's own retries after the alert.
- Whether the server would accept a replayed value: every observed request is refused with 400.

## How to settle it (not done here)

- The Vaultwarden container logs the route and status only. A body-level check needs either the request form at the server (a proxy in the harness, which is not in this repo) or the app's own request log (not present in release builds).
- A control with a _numeric_ early value would show whether the extra requests depend on the value's shape.

## Limits

- Discovery and the spec's run are the two observations used for the known-bug marker (`expectDefect("P3-BW-BUG-003", ...)` in `tests/lane-bitwarden/lane3/intent-001.spec.ts`).
- The SSO control shows no extra request, which narrows the cause to the three callback shapes the probe sends. The SSO control is not a proof of a fix.
