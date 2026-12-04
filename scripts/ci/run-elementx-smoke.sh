#!/usr/bin/env bash
# Runs inside the android-emulator-runner step (KVM emulator, API 34, x86_64). Installs the pinned Element X APK unmodified,
# starts Appium 3 with the pinned UiAutomator2 driver, runs the Element X smoke, then stops Appium.
# Credentials stay in the harness state folder; this script never prints them.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
ART="$ROOT/artifacts/elementx"
mkdir -p "$ART"
log() { printf 'run-elementx-smoke: %s\n' "$*" | tee -a "$ART/run.log"; }

adb wait-for-device
for _ in $(seq 1 120); do
  [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && break
  sleep 2
done
APK="$ROOT/.cache/apks/$(node -e "console.log(require('./apps/pins.json').apps['elementx'].assetName)")"
adb install -r "$APK" > "$ART/install.txt" 2>&1
log "install: $(tr -d '\r' < "$ART/install.txt" | tail -1)"

if npx appium driver list --installed 2>&1 | grep -q "uiautomator2.*8.7.3"; then
  log "appium uiautomator2 driver 8.7.3 already installed"
else
  npx appium driver install --source=npm appium-uiautomator2-driver@8.7.3 > "$ART/appium-driver-install.log" 2>&1
  log "appium driver install exit=$?"
fi
npx appium --port 4723 --log-level warn > "$ART/appium-server.log" 2>&1 &
APPIUM_PID=$!
for _ in $(seq 1 60); do
  curl -fsS http://127.0.0.1:4723/status >/dev/null 2>&1 && break
  sleep 2
done
log "appium status: $(curl -fsS http://127.0.0.1:4723/status >/dev/null 2>&1 && echo up || echo down)"

npm run build > "$ART/build.log" 2>&1 && npx tsc -p tsconfig.test.json >> "$ART/build.log" 2>&1
log "build exit=$?"
timeout 780 node --test dist-test/tests/lane-elementx/elementx.smoke.spec.js > "$ART/smoke.log" 2>&1
SMOKE=$?
log "smoke exit=$SMOKE (124 means the 13 minute cap was hit)"

kill "$APPIUM_PID" 2>/dev/null; wait "$APPIUM_PID" 2>/dev/null
exit "$SMOKE"
