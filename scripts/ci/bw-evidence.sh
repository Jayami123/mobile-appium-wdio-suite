#!/usr/bin/env bash
# Bitwarden lane evidence for gate G0, capture only. Nothing here is typed in from a prompt: every line is cut out of tool output.
# Usage: bw-evidence.sh badging <artifact dir> <apk path>   (aapt2 dump badging of the pinned APK, no emulator needed)
#        bw-evidence.sh ca <artifact dir>                   (ls -laZ of the user CA files; needs adb root, which the device preparation set)
set -uo pipefail
MODE="$1"
ART="$2"
mkdir -p "$ART"
log() { printf 'bw-evidence: %s\n' "$*" | tee -a "$ART/run.log"; }

case "$MODE" in
  badging)
    APK="$3"
    SDK_DIRS=()
    for d in "${ANDROID_HOME:-}" "${ANDROID_SDK_ROOT:-}" /usr/local/lib/android/sdk; do
      [ -n "$d" ] && [ -d "$d/build-tools" ] && SDK_DIRS+=("$d/build-tools")
    done
    AAPT2="$(find "${SDK_DIRS[@]}" -name aapt2 -type f 2>/dev/null | sort -V | tail -1)"
    log "aapt2: ${AAPT2:-NOT FOUND}"
    [ -n "$AAPT2" ] || exit 0
    "$AAPT2" dump badging "$APK" > "$ART/badging.txt" 2>&1
    {
      grep -m1 '^package:' "$ART/badging.txt"
      grep -m1 '^launchable-activity:' "$ART/badging.txt" || echo "launchable-activity: NONE"
      grep -E '^(sdkVersion|targetSdkVersion|native-code):' "$ART/badging.txt"
    } > "$ART/identity.txt"
    log "badging saved ($(wc -l < "$ART/badging.txt") lines)"
    ;;
  ca)
    {
      echo "id: $(timeout 20 adb shell id | tr -d '\r')"
      timeout 20 adb shell ls -laZ /data/misc/user/0/cacerts-added/ 2>&1
    } > "$ART/ca-listing.txt"
    log "ca listing saved ($(wc -l < "$ART/ca-listing.txt") lines)"
    ;;
  *)
    echo "bw-evidence: unknown mode $MODE" >&2
    exit 1
    ;;
esac
