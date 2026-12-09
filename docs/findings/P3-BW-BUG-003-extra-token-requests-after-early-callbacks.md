# P3-BW-BUG-003: unrequested non-numeric 2FA tokens after early callbacks

- **Label:** PRODUCT BUG candidate, proposed. The observation is real on this build. The cause is NOT established. Not reported upstream; the maintainer decides.
- **Case:** `P3-BW-INTENT-001` (lane 3, plausible finding: "a callback sent early is replayed into a later 2FA login").
- **Version:** Bitwarden Android 2026.11.1, the pinned APK (bw-android `9468d84039b8`). Android emulator API 34 x86_64. Vaultwarden 1.37.5 (harness v0.6.17).

## The finding

After three callbacks are sent through the fixture before a login, the app submits token requests that the test did not ask for. The attack types no code. The Vaultwarden log then refuses three of the token requests with `TOTP code is not a number`, which means the server received a non-numeric two-factor token. The app also shows the alert `TOTP code is not a number`. The control and the SSO control get no such refusal.

This is consistent with the callback values being submitted as the two-factor code (the YubiKey-shaped value is 44 modhex characters, so it is non-numeric). That is a hypothesis, not an observation.

## Observed

Server lines are from the Vaultwarden container log of each run (`docker logs` output in the run's artifact, `container-qa-harness-vaultwarden-vaultwarden-1.log`). Each run has the same pattern: one `2FA token not provided` for the control, one for the attack's first request, one for the SSO control, and three `TOTP code is not a number` for the attack's last three requests.

| Run         | Head      | Job                   | Server lines (attack)                                                                                                              | App                                      |
| ----------- | --------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| 48085030593 | `3937745` | `p3-bw-l3-intent-001` | 3 x `TOTP code is not a number`, 3 x `2FA token not provided` in the run (control, attack, SSO control)                            | attack alert `TOTP code is not a number` |
| 48090329244 | `ccd3b8e` | `p3-bw-l3-intent-001` | the same 3 and 3                                                                                                                   | the same alert                           |
| 48093849216 | `6324790` | `p3-bw-l3-intent-001` | the same 3 and 3                                                                                                                   | the same alert                           |
| 48101303491 | `8852fd1` | `p3-bw-l3-intent-001` | the same 3 and 3; the window read in order: `2FA token not provided` (attack's first request), then `TOTP code is not a number` x3 | the same alert                           |
| 48104743027 | `b183ad5` | `p3-bw-l3-intent-001` | the same 3 and 3                                                                                                                   | the same alert                           |

Earlier runs (not counted as the second observation): 48072473755 (discovery, `p3-bw-l3-disc-a`) showed four token requests in the attack and the same alert; 48078863132 (`a7453e6`) showed four token requests, with the spec red before its marker.

The control in every run: one token request, refused with `2FA token not provided`, and an empty two-step code field. The SSO control: one token request, no replay.

After the attack the two-step code field holds 13 characters in every run (the spec's note `code field length 13`). The test typed nothing into it, so that value did not come from the test.

## Not observed

- **The request body.** Vaultwarden logs the reason per request, not the form. So the run does not show which callback produced which request, or which value the non-numeric token was.
- **Whether a valid replay is accepted.** Every attack request was refused with 400, so acceptance of a valid token is not tested.
- **The cause in the app.** Why the app submits the tokens is not shown: no dump of the app's two-step code path, no request log.

## Oracle (in the spec)

- Control (nothing sent first): exactly one token request, and the server refuses it with `no 2FA token`.
- Attack (YubiKey-shaped token, Duo code/state link, WebAuthn link sent through the fixture sender, then the login): the server log must show no `non-numeric 2FA token` refusal, and exactly one token request. The assertion in `tests/lane-bitwarden/lane3/intent-001.spec.ts` is the labelled `expectDefect("P3-BW-BUG-003", ...)`. The spec reads the refusal from the same Vaultwarden window as the requests (`tokenRefusals`).
- SSO control (an SSO callback sent the same way): one token request, no refusal.

## How to settle it (not done here)

- The body: a proxy in the harness that records the form, which is not in this repo. Not done; the harness is read-only here.
- Acceptance: a valid TOTP for the test account sent after an early callback, and the server's answer. Not done in this lane.
- The cause: a numeric early value (for example a fixture callback with digits only) would show whether the extra requests depend on the value's shape.

## Limits

- The known-bug marker holds the attack row. The marker is expected to fail while the requests are made; the row is green only through its labelled failure.
- The SSO control narrows the cause to the three callback shapes the probe sends. It is not a proof of a fix.
