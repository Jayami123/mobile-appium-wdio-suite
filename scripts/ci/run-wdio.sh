#!/usr/bin/env bash
# Runs inside the android-emulator-runner step (KVM emulator, API 34, x86_64). Installs the pinned APK unmodified and
# runs one WebdriverIO suite; @wdio/appium-service starts and stops Appium. Expects `npm run build` to have run.
# Usage: bash scripts/ci/run-wdio.sh <suite> <lane>. SCAN_PRODUCTS and ARTIFACT_NAME come from the job.
set -uo pipefail
SUITE="$1"
LANE="$2"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
ART="$ROOT/artifacts/$LANE"
mkdir -p "$ART"
log() { printf 'run-wdio: %s\n' "$*" | tee -a "$ART/run.log"; }

adb wait-for-device
for _ in $(seq 1 120); do
  [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && break
  sleep 2
done
APK="$ROOT/.cache/apks/$(node -e "console.log(require('./apps/pins.json').apps['$LANE'].assetName)")"
adb install -r "$APK" > "$ART/install.txt" 2>&1
log "install: $(tr -d '\r' < "$ART/install.txt" | tail -1)"

if npx appium driver list --installed 2>&1 | grep -q "uiautomator2.*8.7.3"; then
  log "appium uiautomator2 driver 8.7.3 already installed"
else
  npx appium driver install --source=npm appium-uiautomator2-driver@8.7.3 > "$ART/appium-driver-install.log" 2>&1
  log "appium driver install exit=$?"
fi

# Element X diagnostics (capture only): what the emulator runs on.
[ "$LANE" = "elementx" ] && bash scripts/ci/ex-diagnostics.sh facts "$ART"
# Bitwarden: the APK identity (aapt2 badging) and the emulator facts, through the shared diagnostics script.
if [ "$LANE" = "bitwarden" ]; then
  bash scripts/ci/bw-evidence.sh badging "$ART" "$APK"
  bash scripts/ci/ex-diagnostics.sh facts "$ART"
fi
START="$(date +%s)"

# 14 minutes: above the mocha timeout (11), below the emulator step cap (22) with room for boot and install.
timeout --kill-after=20 840 npx wdio run wdio.conf.ts --suite "$SUITE" > "$ART/smoke.log" 2>&1
CODE=$?
log "wdio $SUITE exit=$CODE (124 means the 14 minute cap was hit)"

# After every Element X run, while the emulator and the harness are still up: container logs, logcat, top, load.
[ "$LANE" = "elementx" ] && bash scripts/ci/ex-diagnostics.sh logs "$ART" "$START"
# Bitwarden: the user CA listing (adbd is still root from the device preparation), then the shared logs capture.
if [ "$LANE" = "bitwarden" ]; then
  bash scripts/ci/bw-evidence.sh ca "$ART"
  bash scripts/ci/ex-diagnostics.sh logs "$ART" "$START"
fi

# Bitwarden G4: how many redactions each file needs (counts only), before the redaction runs.
[ "$LANE" = "bitwarden" ] && node dist/scripts/bw-count-secret.js artifacts 2>&1 | tee "$ART/redaction-counts-before.txt"

# Nothing from the logs is printed unless the redaction ran and the fail-closed scan passed.
if node dist/scripts/redact-artifacts.js artifacts && node dist/scripts/scan-artifacts.js artifacts; then
  node dist/scripts/ci-report.js "$LANE" "$CODE"
  [ "$LANE" = "elementx" ] && node dist/scripts/ex-report.js
else
  log "redaction or secret scan failed: no log tail printed"
  [ "$CODE" = "0" ] && CODE=1
fi
exit "$CODE"
