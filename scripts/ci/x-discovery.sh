#!/usr/bin/env bash
# TEMPORARY Phase 0 discovery probes (job p3-x-discovery). Remove before the PR is marked ready.
# Usage: x-discovery.sh runner | emulator
# Logs every command and its output under artifacts/p3-x-discovery/. Each probe is bounded by timeout and its exit
# code is recorded; a failed probe is evidence, not a reason to retry. The script always exits 0.
# The only state change is the backup manager (probe 3), which is restored to off if it was not on at the start.
# No secret is read, printed or set; no PIN is set; the clock is not changed.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
OUT="$ROOT/artifacts/p3-x-discovery"
mkdir -p "$OUT"
LAST_OUT=""

# run <file> <argv...>: logs "$ <argv>", the output and the exit code. Stdin is closed so adb cannot swallow it.
run() {
  local file="$1"; shift
  local rc
  LAST_OUT="$(timeout 60 "$@" </dev/null 2>&1)"
  rc=$?
  {
    echo "\$ $*"
    printf '%s\n' "$LAST_OUT"
    echo "[exit $rc]"
    echo
  } >> "$OUT/$file"
}

# shellrun <file> <command string>: same, for a pipeline run through bash -c.
shellrun() {
  local file="$1"; local cmd="$2"
  local rc
  LAST_OUT="$(timeout 60 bash -c "$cmd" </dev/null 2>&1)"
  rc=$?
  {
    echo "\$ $cmd"
    printf '%s\n' "$LAST_OUT"
    echo "[exit $rc]"
    echo
  } >> "$OUT/$file"
}

runner_probes() {
  local F=01-runner-tooling.txt
  local tool var
  for tool in aapt2 d8 apksigner zipalign javac keytool; do
    shellrun "$F" "command -v $tool || echo MISSING: $tool"
  done
  for var in ANDROID_HOME ANDROID_SDK_ROOT; do
    if [ -n "${!var:-}" ]; then
      run "$F" ls -la "${!var}/build-tools"
    else
      echo "$var is unset" >> "$OUT/$F"
    fi
  done
  run "$F" ls -la /usr/local/lib/android/sdk/build-tools
  run "$F" java -version
}

emulator_probes() {
  local F
  adb wait-for-device
  for _ in $(seq 1 120); do
    [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && break
    sleep 2
  done

  F=02-identity.txt
  run "$F" adb shell id
  run "$F" adb shell getprop ro.build.type
  run "$F" adb shell getprop ro.build.version.sdk
  run "$F" adb shell su 2000 -c id
  run "$F" adb shell su shell -c id

  F=03-backup.txt
  run "$F" adb shell bmgr enabled
  local was_on="$LAST_OUT"
  run "$F" adb shell bmgr list transports
  run "$F" adb root
  run "$F" adb wait-for-device
  run "$F" adb shell bmgr enable true
  run "$F" adb shell bmgr enabled
  run "$F" adb shell bmgr list transports
  case "$was_on" in
    *true*)
      echo "backup manager was on at start: no restore" >> "$OUT/$F"
      ;;
    *)
      echo "backup manager was not on at start: restoring with bmgr enable false" >> "$OUT/$F"
      run "$F" adb shell bmgr enable false
      ;;
  esac

  F=04-autofill.txt
  shellrun "$F" "adb shell settings list secure | grep -i autofill"
  run "$F" adb shell cmd autofill list
  run "$F" adb shell cmd autofill get bind-instant-service-allowed

  F=05-clipboard.txt
  shellrun "$F" "adb shell dumpsys clipboard | head -80"
  run "$F" adb shell cmd clipboard

  F=06-tts.txt
  shellrun "$F" "adb shell pm list packages | grep -i -E 'tts|speech'"
  run "$F" adb shell settings get secure tts_default_synth

  F=07-locksettings.txt
  run "$F" adb shell locksettings help

  F=08-alarm-clock.txt
  shellrun "$F" "adb shell dumpsys alarm | head -5"
  run "$F" adb shell settings get global auto_time
}

case "${1:-}" in
  runner) runner_probes ;;
  emulator) emulator_probes ;;
  *)
    echo "usage: x-discovery.sh runner | emulator" >&2
    exit 1
    ;;
esac

echo "x-discovery: $1 probes done, $(find "$OUT" -type f | wc -l) file(s) in $OUT"
exit 0
