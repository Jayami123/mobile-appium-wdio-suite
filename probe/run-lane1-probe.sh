#!/usr/bin/env bash
# Probe-only runner (chore/2026-11-29-p3-lane1-live-probe). Mirrors scripts/ci/run-smoke.sh: installs the pinned
# unmodified Nextcloud APK, starts Appium 3 with the pinned UiAutomator2 driver, runs the probe, stops Appium.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
ART="$ROOT/artifacts/lane1-probe"
mkdir -p "$ART"
log() { printf 'run-lane1-probe: %s\n' "$*" | tee -a "$ART/run.log"; }

adb wait-for-device
for _ in $(seq 1 120); do
  [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && break
  sleep 2
done
adb install -r "$ROOT/.cache/apks/nextcloud-files-generic-350010090.apk" > "$ART/install-nextcloud.txt" 2>&1
log "install nextcloud exit=$?"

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

npx tsc -p tsconfig.test.json > "$ART/tsc.log" 2>&1
log "tsc exit=$?"
node "${PROBE_FILE:-probe/lane1-round15.probe.mjs}" > "$ART/probe-stdout.txt" 2>&1
PROBE=$?
log "probe exit=$PROBE"

kill "$APPIUM_PID" 2>/dev/null; wait "$APPIUM_PID" 2>/dev/null
exit "$PROBE"
