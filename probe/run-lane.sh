#!/usr/bin/env bash
# PROBE ONLY (never merged). Runs inside the android-emulator-runner step. Usage: bash probe/run-lane.sh ot|af|ex
# Installs the lane's pinned APK unmodified, records aapt2 and apksigner output, starts Appium, runs the lane script,
# lists the app's data dir as root (SP-5). Always exits 0: the artifacts decide, not this script.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
LANE="${1:?lane required: ot|af|ex}"
case "$LANE" in ot) KEY=opentodo ;; af) KEY=artefact ;; ex) KEY=elementx ;; *) echo "unknown lane" >&2; exit 2 ;; esac
ART="$ROOT/artifacts/p3-probe/$LANE"
mkdir -p "$ART"
log() { printf 'run-lane: %s\n' "$*" | tee -a "$ART/run.log"; }

adb wait-for-device
for _ in $(seq 1 120); do
  [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && break
  sleep 2
done
adb root > "$ART/adb-root.txt" 2>&1
adb wait-for-device
sleep 3
log "adb root: $(tr -d '\r' < "$ART/adb-root.txt" | tail -1)"

APK="$ROOT/.cache/apks/$(node -e "console.log(require('./apps/pins.json').apps['$KEY'].assetName)")"
log "apk present: $([ -f "$APK" ] && echo yes || echo NO)"

# aapt2 and apksigner live under the Android SDK build-tools on the runner image. Find them, never assume a version.
SDK_DIRS=()
for d in "${ANDROID_HOME:-}" "${ANDROID_SDK_ROOT:-}" /usr/local/lib/android/sdk; do [ -n "$d" ] && [ -d "$d/build-tools" ] && SDK_DIRS+=("$d/build-tools"); done
AAPT2="$(find "${SDK_DIRS[@]}" -name aapt2 -type f 2>/dev/null | sort -V | tail -1)"
APKSIGNER="$(find "${SDK_DIRS[@]}" -name apksigner -type f 2>/dev/null | sort -V | tail -1)"
log "aapt2: ${AAPT2:-NOT FOUND}"
log "apksigner: ${APKSIGNER:-NOT FOUND}"
[ -n "$AAPT2" ] && "$AAPT2" dump badging "$APK" > "$ART/badging.txt" 2>&1
[ -n "$APKSIGNER" ] && "$APKSIGNER" verify --print-certs -v "$APK" > "$ART/apksigner.txt" 2>&1
log "badging lines: $(wc -l < "$ART/badging.txt" 2>/dev/null || echo 0)"

adb install -r "$APK" > "$ART/install.txt" 2>&1
log "install: $(tr -d '\r' < "$ART/install.txt" | tail -1)"
adb logcat -c

if npx appium driver list --installed 2>&1 | grep -q "uiautomator2.*8.7.3"; then
  log "uiautomator2 8.7.3 already installed"
else
  npx appium driver install --source=npm appium-uiautomator2-driver@8.7.3 > "$ART/appium-driver-install.log" 2>&1
  log "appium driver install exit=$?"
fi
npx appium --port 4723 --log-level warn > "$ART/appium-server.log" 2>&1 &
APPIUM_PID=$!
for _ in $(seq 1 60); do
  curl -fsS http://127.0.0.1:4723/status > /dev/null 2>&1 && break
  sleep 2
done
log "appium status: $(curl -fsS http://127.0.0.1:4723/status > /dev/null 2>&1 && echo up || echo down)"

if [ "$LANE" = "af" ]; then
  python3 probe/make-sample-files.py "$ART/sample-files" > "$ART/sample-files.log" 2>&1
  adb shell mkdir -p /sdcard/Download
  for f in "$ART"/sample-files/*; do adb push "$f" /sdcard/Download/ > /dev/null 2>&1; done
  log "sample files pushed: $(adb shell ls /sdcard/Download | tr -d '\r' | tr '\n' ' ')"
fi

if [ "$LANE" = "ex" ]; then
  bash probe/lib/install-ca.sh "$ART" > "$ART/install-ca.log" 2>&1
  log "install-ca: $(tail -1 "$ART/install-ca.log")"
fi

timeout 1380 node "probe/${LANE}-probe.mjs" > "$ART/probe.log" 2>&1
RC=$?
log "probe script exit=$RC (124 means the 23-minute cap was hit)"

# SP-5: the app's private data directory, read as root (names only, no file contents).
PKG="$(sed -nE "s/^package: name='([^']*)'.*/\1/p" "$ART/badging.txt" | head -1)"
if [ -n "$PKG" ]; then
  adb shell "ls -laR /data/data/$PKG 2>&1 | head -200" > "$ART/sp5-data-dir.txt" 2>&1
  adb shell "find /data/data/$PKG -type f 2>&1 | head -200" > "$ART/sp5-files.txt" 2>&1
  log "sp5 files listed: $(wc -l < "$ART/sp5-files.txt")"
fi
adb shell "pm dump $PKG 2>/dev/null | grep -m3 -i 'primaryCpuAbi\|versionName'" > "$ART/pm-abi.txt" 2>&1
adb logcat -d 2>/dev/null | grep -i -E "FATAL EXCEPTION|ANR in" | grep -v -i -E "password|token|secret" | head -40 > "$ART/crash-lines.txt"
kill "$APPIUM_PID" 2>/dev/null; wait "$APPIUM_PID" 2>/dev/null
exit 0
