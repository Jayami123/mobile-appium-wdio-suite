#!/usr/bin/env bash
# Runs inside the android-emulator-runner step of job p3-jop-offline-sync-conflicts (KVM emulator, API 34, x86_64).
# Installs the pinned Joplin APK unmodified, starts Appium 3 with the pinned UiAutomator2 driver, runs the Lane 4 specs
# with node:test, then stops Appium. Credentials are exported to this step by an earlier masked step; this script never
# prints them. Copied from scripts/ci/run-smoke.sh (Lane 0), which is not edited.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
ART="$ROOT/artifacts/lane4-jop-offline-sync-conflicts"
mkdirs_ok=0
mkdir -p "$ART" && mkdirs_ok=1
log() { printf 'lane4: %s\n' "$*" | tee -a "$ART/run.log"; }

adb wait-for-device
for _ in $(seq 1 120); do
  [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && break
  sleep 2
done
APK_DIR="$ROOT/.cache/apks"
adb install -r "$APK_DIR/joplin-v3.7.12.apk" > "$ART/install-joplin.txt" 2>&1
log "install joplin: $(tail -1 "$ART/install-joplin.txt")"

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
node --test dist-test/tests/lane4-jop-offline-sync-conflicts/*.spec.js > "$ART/specs.log" 2>&1
SPECS=$?
log "lane 4 specs exit=$SPECS"

kill "$APPIUM_PID" 2>/dev/null; wait "$APPIUM_PID" 2>/dev/null
[ "$mkdirs_ok" = "1" ] || exit 1
exit "$SPECS"
