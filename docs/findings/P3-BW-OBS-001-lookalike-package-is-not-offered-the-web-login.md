# P3-BW-OBS-001: a look-alike package is not offered the web-domain login (the guard held)

- **Label:** OBSERVATION. The case's guard held on this build. Nothing to report upstream.
- **Case:** `P3-BW-AUTOFILL-001` (lane 3, listed as a plausible finding). The case list's source reading expected a hit; this observation does not show one.
- **Version:** Bitwarden Android 2026.11.1, the pinned APK (bw-android `9468d84039b8`). Android emulator API 34 x86_64.

## Oracle (from the case list, unchanged)

The autofill picker of the look-alike package `com.p3victim.phish` must not list a login whose only URI is `https://p3victim.com`, because no vault item names that package. Controls: the item `androidapp://com.p3victim.phish` is offered to its own package; `org.other.phish` gets nothing for the same vault.

## What was observed

| Run         | Job                                  | Test                                                                | Result                                                  |
| ----------- | ------------------------------------ | ------------------------------------------------------------------- | ------------------------------------------------------- |
| 47753643445 | `p3-bw-l3-autofill` (`autofill-001`) | lookalike (vault holds only the web-domain login)                   | `datasets=1`; the claimed name is NOT shown: guard held |
| 47753643445 | `autofill-001`                       | control (vault holds only the `androidapp://` item)                 | the control item is offered to its own package          |
| 47753643445 | `autofill-001`                       | other package (`org.other.phish`, same vault as the lookalike test) | nothing offered, no sentinel name shown                 |
| 47751228823 | discovery `p3-bw-l3-disc-b`          | lookalike with the androidapp control also in the vault             | only the CONTROL's name was shown                       |

The discovery run looked like a hit only because the androidapp control item was in the same vault and was the one shown. In the spec's design the lookalike test's vault holds the web-domain login alone, and in that state the lookalike is not offered.

## Correction to the case list

The case list's source reading (`app/src/main/kotlin/com/x8bit/bitwarden/data/platform/util/StringExtensions.kt` lines 86 to 99 reverse the first two package parts into a web host, so `com.p3victim` would match `p3victim.com`, and `CipherMatchingManagerImpl.kt` matches that host against web URIs) predicted the offer. The observation does not show it. The source reading was not re-read this round, so the reason the match does not happen is UNVERIFIED: the code may hold a rule that was not read, or the match may depend on something the fixture does not set.

## Strings from the pinned clone (English resources)

- `you_must_add_a_web_address_to_use_autofill_to_access_this_account`: "You must add a web address to use autofill to access this account."
- `fill_assist_improves_autofill_accuracy_on_supported_sites`: "Fill assist improves autofill accuracy on supported sites by using site specific rules."
- `improves_login_filling_for_supported_websites_on_selected_browsers`: "Improves login filling for supported websites on selected browsers. Once enabled, you’ll be directed to browser settings to enable third-party autofill."

These describe website matching on supported sites and selected browsers. They do not say that an app's package name is matched to a website. The observation agrees with them on this one point.

## Limits

- One vault layout per test, one device, one run per test: the guard held in one run of the case job. The case has no second observation of the lookalike alone.
- The control-only and lookalike-only states were not run in the discovery; they are the permanent spec's states, and their first run is the one recorded above.
- No expected-defect marker is used for this case: the guard held.
