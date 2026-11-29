#!/usr/bin/env bash
# Runs inside the android-emulator-runner step (KVM emulator, API 34, x86_64) for the Lane 1 job. Installs the pinned
# Nextcloud APK unmodified, starts Appium 3 with the pinned UiAutomator2 driver, runs the Lane 1 setup proofs, then stops
# Appium. Credentials were exported to this step by an earlier masked step; this script never prints them.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
ART="$ROOT/artifacts/lane1-nc-offline-sync"
mkdir -p "$ART"
log() { printf 'run-lane1: %s\n' "$*" | tee -a "$ART/run.log"; }

adb wait-for-device
for _ in $(seq 1 120); do
  [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && break
  sleep 2
done
APK_DIR="$ROOT/.cache/apks"
adb install -r "$APK_DIR/nextcloud-files-generic-350010090.apk" > "$ART/install-nextcloud.txt" 2>&1
log "install nextcloud exit=$?"

# Appium 3 with the pinned UiAutomator2 driver (same registration as the Lane 0 runner).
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

npm run build > "$ART/build.log" 2>&1 && npm run test > "$ART/unit.log" 2>&1
log "unit tests exit=$?"
node --test --test-concurrency=1 dist-test/tests/lane1-nc-offline-sync/infra.spec.js dist-test/tests/lane1-nc-offline-sync/drop.spec.js > "$ART/specs.log" 2>&1
SPEC=$?
log "lane1 specs (setup proofs and mid-transfer drop) exit=$SPEC"

kill "$APPIUM_PID" 2>/dev/null; wait "$APPIUM_PID" 2>/dev/null
exit "$SPEC"
