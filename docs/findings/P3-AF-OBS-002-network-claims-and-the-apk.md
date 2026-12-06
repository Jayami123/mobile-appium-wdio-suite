# P3-AF-OBS-002: PRIVACY.md and SECURITY.md against the pinned APK

- **Kind:** OBSERVATION. The case is `P3-AF-NET-001`; the plan asked for the PRIVACY.md and SECURITY.md conflict to be resolved.
- **Version:** Artefact v3.0.0-beta.11, the pinned release APK; documents read at the tag and at the default branch `40fd78e` (2 Dec 2026).

## What the documents say

- `PRIVACY.md` (effective 7 Nov 2026), "Network access": "Artefact does not request Android's `INTERNET` permission, so it cannot reach the network."
- `SECURITY.md`, line 19: "Artefact processes selected documents locally and does not provide a document-upload service. The FOSS build can make requests for the optional Office engine download
  and when converting a web address you enter to PDF."

## What the APK shows

- The permission list has no `INTERNET`: `aapt2 dump badging` (lane 0, run 47557726406) and the installed package's `dumpsys package` (lane 2 discovery h1a, run 47637318033) both list
  five permissions: `RECORD_AUDIO`, `VIBRATE`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK` and the app's own `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`.
- The app process is not in the inet group: `Groups: 9997 20141 50141` (discovery h1c); 3003 is absent.
- The sockets of the app's uid over a session are measured by `P3-AF-NET-001` itself (no connection to a non-loopback peer, no listener off loopback); see the evidence file for its runs.

## Resolution

**PRIVACY.md and the APK agree.** The SECURITY.md sentence about the optional Office engine download and web-address conversion **does not apply to this APK**, which requests no `INTERNET`
(the phrase refers to "the FOSS build", a different flavour from the pinned release APK; the pin is the GitHub release APK, which is the build without a network permission, lane 0 A4). The
documents do not contradict the APK; they contradict each other only if SECURITY.md is read as describing the pinned build. Not a defect of the app; a documentation inconsistency upstream.
