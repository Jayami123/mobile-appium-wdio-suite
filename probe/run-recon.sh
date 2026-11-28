#!/usr/bin/env bash
# Probe-only round 1 (recon). Runs inside the android-emulator-runner script step.
# Records: device facts, Nextcloud reachability from the emulator, aapt2 badging for both APKs,
# install and launch of each app, and a uiautomator XML dump plus screenshot per app.
# No credentials are read or used in this round.
set -uo pipefail
OUT="$(cd "$(dirname "$0")/.." && pwd)/probe-output/recon"
mkdir -p "$OUT"
APK_DIR="$(cat "${RUNNER_TEMP:-/tmp}/p3-apk-dir")"
log() { printf '%s\n' "$*" | tee -a "$OUT/actions.log"; }

ANDROID_BT="$(ls -d "$ANDROID_HOME"/build-tools/*/ 2>/dev/null | sort -V | tail -1)"
AAPT2="${ANDROID_BT}aapt2"

adb wait-for-device
for _ in $(seq 1 120); do
  [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && break
  sleep 2
done
adb shell getprop ro.build.version.sdk | tr -d '\r' > "$OUT/device-sdk.txt"
adb shell getprop ro.product.cpu.abi | tr -d '\r' > "$OUT/device-abi.txt"
log "device sdk=$(cat "$OUT/device-sdk.txt") abi=$(cat "$OUT/device-abi.txt")"

# G1 partial: reachability of the harness Nextcloud from the emulator (no credentials).
adb shell "toybox nc -z -w 5 10.0.2.2 8080 >/dev/null 2>&1 && echo reachable || echo unreachable" | tr -d '\r' > "$OUT/g1-nc-reachable.txt" 2>&1
log "10.0.2.2:8080 from emulator: $(cat "$OUT/g1-nc-reachable.txt")"

for apk in nextcloud-files-generic-350010090.apk joplin-v3.7.12.apk; do
  name="${apk%.apk}"
  "$AAPT2" dump badging "$APK_DIR/$apk" | grep -E "^package|^launchable-activity|^sdkVersion|^targetSdkVersion" > "$OUT/$name.badging.txt" || log "aapt2 failed for $name"
  "$AAPT2" dump xmltree --file AndroidManifest.xml "$APK_DIR/$apk" 2>/dev/null | grep -E "allowBackup|FLAG_SECURE|exported" > "$OUT/$name.manifest-flags.txt" || true
  adb install -r "$APK_DIR/$apk" > "$OUT/$name.install.txt" 2>&1 || log "install failed for $name"
  pkg="$(grep -oE "name='[^']+'" "$OUT/$name.badging.txt" | head -1 | cut -d"'" -f2)"
  act="$(grep -oE "launchable-activity: name='[^']+'" "$OUT/$name.badging.txt" | head -1 | cut -d"'" -f2)"
  log "$name package=$pkg launchable=$act"
  if [ -n "$act" ]; then
    adb shell am start -W -n "$pkg/$act" > "$OUT/$name.launch.txt" 2>&1
  else
    adb shell monkey -p "$pkg" -c android.intent.category.LAUNCHER 1 > "$OUT/$name.launch.txt" 2>&1
  fi
  sleep 25
  adb shell uiautomator dump /sdcard/window.xml >/dev/null 2>&1
  adb pull /sdcard/window.xml "$OUT/$name.window.xml" >/dev/null 2>&1 || log "no uiautomator dump for $name"
  adb exec-out screencap -p > "$OUT/$name.png" 2>/dev/null || log "screencap failed for $name"
  adb shell dumpsys window | grep -E "mCurrentFocus" > "$OUT/$name.focus.txt" 2>&1
  adb shell am force-stop "$pkg"
done

adb logcat -d -t 2000 | grep -viE "password|token|secret|authorization" > "$OUT/logcat-redacted.txt" 2>/dev/null
log "round 1 recon complete"
