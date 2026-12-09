# P3-AF-FIND-002: no data extraction rules, backup off

- **Kind:** FINDING (hardening), not a bug. Recorded as `P3-AF-FIND-001` was: the app is not backed up, so the gap is a missing rule, not a leak.
- **Case:** `P3-AF-BACKUP-001`. Its static rule is recorded as an observation, not asserted; its dynamic result is PROTECTED.
- **Version:** Artefact v3.0.0-beta.11, the pinned APK, unmodified. `targetSdk` 37 (`android/app/build.gradle.kts:250`). Android emulator API 34 x86_64 in CI.
- **Evidence:** counted runs 47693093698 and 47699443484 (BACKUP 2 of 2 green each). Evidence file: [docs/evidence/p3-af-lane3.md](../evidence/p3-af-lane3.md).

## What is measured

Static, from the merged manifest (`aapt2 dump xmltree` of the pinned APK, parsed by `src/mobile/artefact/manifest-backup.ts`):

- `allowBackup="false"` (`android/app/src/main/AndroidManifest.xml:33`).
- No `android:dataExtractionRules` and no `android:fullBackupContent`. The `res/xml` folder holds only `file_paths.xml` and the four widget files.
- `targetSdk` is 37.

For comparison, the Bitwarden and OpenTodo apps ship backup rules.

Dynamic, on the emulator with the local transport:

- `bmgr` was off at the start. The case turned it on (`bmgr enable true`) and restored it to off afterwards.
- The control package `com.p3probe.control` (`allowBackup="true"`) was backed up: `_full/com.p3probe.control`, listed under "Ever backed up".
- Artefact: `bmgr backupnow` answered "Backup is not allowed". Its classification is not-backed-up, with the control present. The oracle grades this PROTECTED.

## Reading

The app opts out of backup with `allowBackup="false"`, and the local transport honours that. So the data is not in the backup on this device. The gap is that the app declares no rules at all: if backup were enabled later, or a device-to-device transfer were used, nothing in the manifest would limit what is copied. That is hardening, a finding about what the app keeps, in the same way as `P3-AF-FIND-001`; it is not a defect that leaks data today.

## What is not known

- Device-to-device transfer cannot run in CI. The Google documentation claim about `allowBackup="false"` and the API 31 and up behaviour was not checked here.
- Whether the app's cache files (see `P3-AF-BUG-005`) would be in a transfer if a rule allowed one is not measured.

## Upstream

Not reported. The maintainer decides whether this is worth raising with the upstream project.
