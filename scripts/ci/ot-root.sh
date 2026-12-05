#!/usr/bin/env bash
# Runs inside the android-emulator-runner step of the OpenTodo lane jobs (never the smoke job). Roots the emulator before
# any Appium session starts, then hands over to run-wdio.sh. `adb root` restarts adbd and kills a running UiAutomator2
# server, so it must come first. If root fails after its 3 tries the attempt is void: it is not a pass and not a fail.
# Usage: bash scripts/ci/ot-root.sh <suite> opentodo
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
ART="$ROOT/artifacts/opentodo"
mkdir -p "$ART"
adb wait-for-device
for _ in $(seq 1 120); do
  [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && break
  sleep 2
done
if ! node dist/src/mobile/opentodo/root-cli.js 2>&1 | tee -a "$ART/root.log"; then :; fi
if grep -q "ATTEMPT VOID" "$ART/root.log"; then
  echo "ot-root: ATTEMPT VOID, adb root failed after its tries; this attempt does not count" | tee -a "$ART/run.log"
  exit 3
fi
exec bash scripts/ci/run-wdio.sh "$@"
