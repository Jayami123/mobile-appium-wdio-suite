#!/usr/bin/env bash
# PROBE ONLY (never merged). Runs inside the android-emulator-runner step. Same install/Appium pattern as Lane 0's
# scripts/ci/run-smoke.sh, but runs the Lane 4 round script. Credentials are read in-process and never printed.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
ROUND="${PROBE_ROUND:-10}"
ART="$ROOT/artifacts/lane4-probe"
mkdir -p "$ART"
log() { printf 'probe: %s\n' "$*" | tee -a "$ART/run.log"; }

adb wait-for-device
for _ in $(seq 1 120); do
  [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && break
  sleep 2
done
adb install -r ".cache/apks/joplin-v3.7.12.apk" > "$ART/install-joplin.txt" 2>&1
log "install joplin: $(tail -1 "$ART/install-joplin.txt")"
adb install -r ".cache/apks/nextcloud-files-generic-350010090.apk" > "$ART/install-nextcloud.txt" 2>&1 || true

if npx appium driver list --installed 2>&1 | grep -q "uiautomator2.*8.7.3"; then
  log "uiautomator2 8.7.3 already installed"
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

node "probe/lane4-probe-round${ROUND}.mjs" > "$ART/round${ROUND}.log" 2>&1
RC=$?
log "round ${ROUND} exit=$RC"
kill "$APPIUM_PID" 2>/dev/null; wait "$APPIUM_PID" 2>/dev/null
exit 0
