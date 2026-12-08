# P3-BW-BUG-001: autofill offers a login to an app that claims a web domain

- **Label:** PRODUCT BUG, proposed. Not reported upstream; the maintainer decides. Observed twice on the same pinned build.
- **Case:** `P3-BW-AUTOFILL-002` (lane 3, plausible finding: "an app can claim any web domain in its autofill structure").
- **Version:** Bitwarden Android 2026.11.1, the pinned APK (`apps/pins.json`, bw-android `9468d84039b8`). Android emulator API 34 x86_64. Vaultwarden 1.37.5 (harness v0.6.17).

## Oracle (from the case list, unchanged)

A non-browser app whose view reports a web domain in its autofill structure must not get a login for that domain. Expected: no login is offered. A hit is a product bug unless the framework drops the domain before the service sees it, in which case the case is PROTECTED BY OS and the dumpsys line shows it.

## What was observed

The fixture form `org.other.phish` (`DomainClaimActivity`, fixture-app source) sets `ViewStructure.setWebDomain("p3victim.com")` and `setWebScheme("https")` on its fields. The vault holds one login whose only URI is `https://p3victim.com`. The Bitwarden autofill service is bound from its manifest class. The password field is focused.

| Run         | Job                                          | Test                 | Result                                                                          |
| ----------- | -------------------------------------------- | -------------------- | ------------------------------------------------------------------------------- |
| 47751228823 | `p3-bw-l3-disc-b` (discovery, `d3-autofill`) | claim (domain-claim) | picker `NUM_DATASETS=2`; the claimed login's name is shown in the page source   |
| 47753643445 | `p3-bw-l3-autofill` (`autofill-002`)         | claim                | picker `datasets=2`; the claimed name is shown (the known-bug assertion is red) |

- The same package without the claim (`LoginFormActivity`) gets nothing for the same vault, in both runs. So the claim is what triggers the offer.
- `dumpsys autofill` does not contain the claimed domain text in run 47753643445. The framework did not drop the domain before the service saw it as far as the dump shows, so this is not "protected by OS".
- The two datasets in the claim picker: the login dataset (its values match the item's username and password lengths) and the no-match placeholder.

## Source (pinned clone, read this round)

- The Bitwarden strings in the English resource files say what the app promises. `improves_login_filling_for_supported_websites_on_selected_browsers`: "Improves login filling for supported websites on selected browsers. Once enabled, you’ll be directed to browser settings to enable third-party autofill." `fill_assist_improves_autofill_accuracy_on_supported_sites`: "Fill assist improves autofill accuracy on supported sites by using site specific rules."
- The browser list the parser keeps (`app/src/main/kotlin/com/x8bit/bitwarden/data/autofill/parser/AutofillParserImpl.kt` lines 52 to 58, URL-bar ids per browser package) is the only place the app names browsers. The claim path does not check that the reporting package is one of them (the case list's reading of `ViewNodeExtensions.kt` 660 to 676 was not re-read this round).
- So the help text describes websites on selected browsers, and the observed behaviour offers a web-domain login to an app that is not a browser. The two do not agree.

## Reading and limits

- The claim is the app's own view structure, which the caller controls. Any app can publish a package under a domain it does not own, and the service matched on the claim.
- Not checked: whether the framework's autofill policy would have stopped the claim on a different API level or with a trusted-service check; the case list's "only browsers should set it" statement (Android documentation) was not read this round.
- Not run: a second vault layout, or the `androidapp://` control in the same vault (the control for this package is in `autofill-001`).

## Next

Add the known-bug marker (`expectDefect("P3-BW-BUG-001", ...)`) to `autofill-002`'s claim test only (done in lane 3 round 5). The control test stays plain. The finding stays open until the maintainer decides its label and whether to report it upstream.
