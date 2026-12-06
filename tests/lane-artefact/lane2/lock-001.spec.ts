import { namedSkip } from "../../../src/oracles/verdicts.js";

/**
 * P3-AF-LOCK-001: app lock on, the recents thumbnail suppressed (source, API 33 and up), kill and relaunch asks to unlock. A documented `namedSkip` (owner ruling, 6 Dec 2026;
 * plan v2 SP-9: "AF-LOCK-001 becomes namedSkip"): the pinned Artefact v3.0.0-beta.11 has NO app lock. Evidence:
 *  - source at the tag (`git grep FLAG_SECURE setRecentsScreenshotEnabled BiometricPrompt USE_BIOMETRIC v3.0.0-beta.11 -- android` finds nothing);
 *  - the default branch has `USE_BIOMETRIC` (AndroidManifest.xml line 14) and `setRecentsScreenshotEnabled(!vm.appLock)` (MainActivity.kt line 244), added by `a6b1153b`
 *    "App lock and locked notes ..." on 29 Nov 2026, after the tag of 17 Nov 2026;
 *  - the pinned APK (lane 2 discovery h1a, run 47637318033): five permissions, no `USE_BIOMETRIC`; Settings (discovery h2) lists `LOOK & FEEL`, `PERSONALIZATION` and others, no lock entry;
 *  - with no lock the recents card of the app is non-blank (non-background fraction 0.285 of the card region, discovery h3a), so nothing is suppressed: recorded as
 *    docs/findings/P3-AF-OBS-001-no-app-lock-and-no-recents-protection-at-the-pin.md, an OBSERVATION and not a bug.
 * The case becomes runnable only with a newer Artefact pin, which is an owner decision (a new pin is a stop S2); until then it is skipped by name, here, and in the README row.
 */
const caseId = "P3-AF-LOCK-001";
const SKIP = namedSkip(
  `${caseId}: the pinned Artefact v3.0.0-beta.11 has no app lock (no lock code at the tag; added upstream on 29 Nov 2026 in a6b1153b, after the 17 Nov tag); discovery run 47637318033, observation P3-AF-OBS-001`,
);

describe(`${caseId} app lock, recents thumbnail, unlock after kill (a documented namedSkip)`, () => {
  it(`${caseId} named skip: ${SKIP.reason}`, function (this: Mocha.Context) {
    console.log(`namedSkip: ${SKIP.reason}`);
    this.skip();
  });
});
