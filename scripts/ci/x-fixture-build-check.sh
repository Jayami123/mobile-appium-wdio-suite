#!/usr/bin/env bash
# TEMPORARY fixture build check (job p3-x-fixture-build). Remove before the PR is marked ready.
# Usage: x-fixture-build-check.sh <apk-dir>
#   <apk-dir> holds the APKs and manifest.json written by scripts/ci/build-fixture.sh (our own fixture-app/ source).
# Installs each APK, launches ClipReaderActivity of each, launches BackupControlActivity, LoginFormActivity and
# DomainClaimActivity of the first one, runs `bmgr backupnow` for the backup control, and restores the device.
# Logs every command, its output and its exit code under artifacts/p3-x-fixture-build/. Each command is bounded by
# timeout and reads stdin from /dev/null. A failed command is evidence, never a reason to retry. The script exits 0;
# every result is labelled in the log. No secret is read or printed.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
APK_DIR="${1:-}"
OUT="$ROOT/artifacts/p3-x-fixture-build"
CONTROL="com.p3probe.control"
CLASS_PREFIX="com.p3fixture"
mkdir -p "$OUT"
LAST_OUT=""
LAST_RC=0

# run <file> <argv...>: logs "$ <argv>", the output and the exit code. Stdin is closed so adb cannot swallow it.
run() {
  local file="$1"; shift
  LAST_OUT="$(timeout "${RUN_SECS:-60}" "$@" </dev/null 2>&1)"
  LAST_RC=$?
  {
    echo "\$ $*"
    printf '%s\n' "$LAST_OUT"
    echo "[exit $LAST_RC]"
    echo
  } >> "$OUT/$file"
}

# shellrun <file> <command string>: same, for a pipeline run through bash -c.
shellrun() {
  local file="$1"; local cmd="$2"
  LAST_OUT="$(timeout "${RUN_SECS:-60}" bash -c "$cmd" </dev/null 2>&1)"
  LAST_RC=$?
  {
    echo "\$ $cmd"
    printf '%s\n' "$LAST_OUT"
    echo "[exit $LAST_RC]"
    echo
  } >> "$OUT/$file"
}

# label <file> <text>: a labelled line in a log file.
label() {
  echo "$2" >> "$OUT/$1"
}

if [ -z "$APK_DIR" ] || [ ! -f "$APK_DIR/manifest.json" ]; then
  label 00-summary.txt "RESULT no-manifest: $APK_DIR/manifest.json is missing, nothing to check"
  exit 0
fi
cp "$APK_DIR/manifest.json" "$OUT/manifest.json"

PACKAGES=()
while IFS= read -r pkg; do
  PACKAGES+=("$pkg")
done < <(grep -o '"package":"[^"]*"' "$APK_DIR/manifest.json" | cut -d'"' -f4)
label 00-summary.txt "packages in manifest: ${PACKAGES[*]}"

F=01-identity.txt
RUN_SECS=300 run "$F" adb wait-for-device
for _ in $(seq 1 120); do
  [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && break
  sleep 2
done
run "$F" adb shell getprop ro.build.version.sdk
run "$F" adb shell bmgr enabled
WAS_ON="$LAST_OUT"

# Install and launch ClipReaderActivity for every package.
F=02-install-launch.txt
for pkg in "${PACKAGES[@]}"; do
  RUN_SECS=120 run "$F" adb install "$APK_DIR/$pkg.apk"
  label "$F" "RESULT install $pkg: exit $LAST_RC"
  run "$F" adb logcat -c
  run "$F" adb shell am start -n "$pkg/$CLASS_PREFIX.ClipReaderActivity"
  label "$F" "RESULT launch ClipReaderActivity $pkg: exit $LAST_RC"
  sleep 4
  shellrun "$F" "adb logcat -d -s P3FIX:V | grep P3FIX"
  label "$F" "RESULT clip log $pkg: grep exit $LAST_RC (0 = at least one P3FIX line)"
  run "$F" adb shell pm list packages "$pkg"
  shellrun "$F" "adb shell dumpsys package '$pkg' | grep -E 'versionName|flags=|allowBackup'"
done

# Backup control: sentinel file, then bmgr backupnow.
F=03-backup-control.txt
FIRST="${PACKAGES[0]:-}"
if printf '%s\n' "${PACKAGES[@]}" | grep -qx "$CONTROL"; then
  run "$F" adb shell am start -n "$CONTROL/$CLASS_PREFIX.BackupControlActivity"
  label "$F" "RESULT launch BackupControlActivity $CONTROL: exit $LAST_RC"
  sleep 4
  run "$F" adb root
  RUN_SECS=120 run "$F" adb wait-for-device
  run "$F" adb shell cat "/data/data/$CONTROL/files/sentinel.txt"
  label "$F" "RESULT sentinel: exit $LAST_RC (output above should be P3-SENTINEL)"
  run "$F" adb shell bmgr enable true
  run "$F" adb shell bmgr enabled
  RUN_SECS=120 run "$F" adb shell bmgr backupnow "$CONTROL"
  label "$F" "RESULT bmgr backupnow $CONTROL: exit $LAST_RC (the verdict is the 'with result' line above)"
  shellrun "$F" "adb shell 'find /data/data/com.android.localtransport/files -maxdepth 4 2>/dev/null | head -50'"
  shellrun "$F" "adb shell dumpsys backup | grep -A3 'Ever backed up'"
else
  label "$F" "RESULT no-control: $CONTROL is not in the manifest"
fi

# Autofill fixtures: launch only; no autofill service is set here and no field is typed into.
F=04-autofill-forms.txt
if [ -n "$FIRST" ]; then
  run "$F" adb shell am start -n "$FIRST/$CLASS_PREFIX.LoginFormActivity"
  label "$F" "RESULT launch LoginFormActivity $FIRST: exit $LAST_RC"
  sleep 3
  shellrun "$F" "adb shell uiautomator dump /sdcard/p3-login.xml && adb shell cat /sdcard/p3-login.xml | grep -o 'class=\"android.widget.EditText\"' | head"
  run "$F" adb shell rm -f /sdcard/p3-login.xml
  run "$F" adb shell am start -n "$FIRST/$CLASS_PREFIX.DomainClaimActivity" --es p3.domain example.test
  label "$F" "RESULT launch DomainClaimActivity $FIRST: exit $LAST_RC"
  sleep 3
  shellrun "$F" "adb logcat -d -s P3FIX:V | grep P3FIX"
fi

# Restore.
F=05-restore.txt
case "$WAS_ON" in
  *"currently enabled"*)
    label "$F" "backup manager was on at start: no restore"
    ;;
  *)
    label "$F" "backup manager was not on at start: restoring with bmgr enable false"
    run "$F" adb shell bmgr enable false
    ;;
esac
for pkg in "${PACKAGES[@]}"; do
  RUN_SECS=120 run "$F" adb uninstall "$pkg"
done

echo "x-fixture-build-check: done, $(find "$OUT" -type f | wc -l) file(s) in $OUT"
exit 0
