# P3-AF-OBS-001: no app lock and no recents protection at the pinned Artefact

- **Kind:** OBSERVATION (owner ruling, 6 Dec 2026). Not a bug: the feature does not exist at the pinned version.
- **Version:** Artefact v3.0.0-beta.11 (tag of 17 Nov 2026), the official APK pinned in `apps/pins.json`.
- **Case:** `P3-AF-LOCK-001` is a `namedSkip` for this reason (`tests/lane-artefact/lane2/lock-001.spec.ts`).

## What is missing

- **No app lock.** `git grep -i "BiometricPrompt\|USE_BIOMETRIC" v3.0.0-beta.11 -- android` finds nothing; the pinned APK requests five permissions and none is `USE_BIOMETRIC`
  (lane 2 discovery h1a, run 47637318033, `badging.txt`); Settings (`LOOK & FEEL`, `PERSONALIZATION`, ...) has no lock entry (discovery h2).
- **No `FLAG_SECURE` and no recents protection.** `git grep "FLAG_SECURE\|setRecentsScreenshotEnabled" v3.0.0-beta.11 -- android` finds nothing. The window list in discovery h3a shows
  the app's `MainActivity` window with no secure flag read (the flags line was not captured; the source grep is the evidence), and the recents card is **not blank**: the non-background
  fraction of the card region is 0.2850 (`h3a-recents-stats.json`, background 197,198,209; the screenshot `h3a-recents.png`). So the app's content is visible in the recents thumbnail.

## Why it is only an observation

The plan's AF-LOCK facts (an app lock, `setRecentsScreenshotEnabled(!appLock)` on API 33 and up) describe newer code: the default branch has `USE_BIOMETRIC` in the manifest (line 14) and
`if (SDK_INT >= 33) setRecentsScreenshotEnabled(!vm.appLock)` in `MainActivity.kt` (line 244), added by `a6b1153b` "App lock and locked notes ..." on 29 Nov 2026, after the tag. At the pin
there is no lock to protect anything with, so a visible recents thumbnail is not a defect of a lock. It is recorded because a reader of the plan may assume protection that this build does not have.
A newer pin would make `P3-AF-LOCK-001` runnable; a new pin is an owner decision (stop S2) and is not proposed here.
