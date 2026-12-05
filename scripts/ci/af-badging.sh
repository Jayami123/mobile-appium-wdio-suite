#!/usr/bin/env bash
# TEMPORARY (removed with the discovery code, D12). No emulator. Reads the identity of the pinned Artefact APK with
# aapt2 and apksigner from the runner's Android SDK build-tools and writes artifacts/artefact/. Nothing is guessed:
# every summary line is cut out of the tool output.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
ART="$ROOT/artifacts/artefact"
mkdir -p "$ART"
log() { printf 'af-badging: %s\n' "$*" | tee -a "$ART/run.log"; }

APK="$ROOT/.cache/apks/$(node -e "console.log(require('./apps/pins.json').apps['artefact'].assetName)")"
[ -f "$APK" ] || { log "apk missing"; exit 1; }

SDK_DIRS=()
for d in "${ANDROID_HOME:-}" "${ANDROID_SDK_ROOT:-}" /usr/local/lib/android/sdk; do
  [ -n "$d" ] && [ -d "$d/build-tools" ] && SDK_DIRS+=("$d/build-tools")
done
AAPT2="$(find "${SDK_DIRS[@]}" -name aapt2 -type f 2>/dev/null | sort -V | tail -1)"
APKSIGNER="$(find "${SDK_DIRS[@]}" -name apksigner -type f 2>/dev/null | sort -V | tail -1)"
log "aapt2: ${AAPT2:-NOT FOUND}"
log "apksigner: ${APKSIGNER:-NOT FOUND}"
[ -n "$AAPT2" ] || exit 1

"$AAPT2" dump badging "$APK" > "$ART/badging.txt" 2>&1
[ -n "$APKSIGNER" ] && "$APKSIGNER" verify --print-certs -v "$APK" > "$ART/apksigner.txt" 2>&1

{
  echo "== identity (cut from badging.txt) =="
  grep -m1 '^package:' "$ART/badging.txt"
  grep -m1 '^launchable-activity:' "$ART/badging.txt" || echo "launchable-activity: NONE"
  grep -E '^(sdkVersion|minSdkVersion|targetSdkVersion|native-code):' "$ART/badging.txt"
  echo "== permissions =="
  grep -E '^(uses-permission|uses-permission-sdk-23):' "$ART/badging.txt" || echo "none"
  if grep -q "android.permission.INTERNET" "$ART/badging.txt"; then echo "INTERNET: yes"; else echo "INTERNET: no"; fi
  echo "== signer (cut from apksigner.txt) =="
  grep -E 'Signer( #1)?: certificate (DN|SHA-256 digest)|^Verified using' "$ART/apksigner.txt" 2>/dev/null || echo "no apksigner output"
  if grep -q "Android Debug" "$ART/apksigner.txt" 2>/dev/null; then echo "debug cert: yes"; else echo "debug cert: no"; fi
} > "$ART/identity.txt"
cat "$ART/identity.txt"
