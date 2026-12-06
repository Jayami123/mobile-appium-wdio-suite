#!/usr/bin/env bash
# TEMPORARY fixture build and backup probe (job p3-x-fixture-probe). Remove before the PR is marked ready.
# Usage: x-fixture-probe.sh sdk | emulator
#   sdk:      lists the Android SDK and builds the probe fixture from scripts/ci/x-fixture-probe/ (our own source).
#   emulator: installs that fixture and runs the clipboard, backup and autofill probes, then restores the device.
# Logs every command, its output and its exit code under artifacts/p3-x-fixture-probe/. Each command is bounded by
# timeout and reads stdin from /dev/null. A failed command is evidence, never a reason to retry. The script exits 0.
# The throwaway keystore and the APK live under .cache/, which is not uploaded. The keystore password is generated,
# masked before first use and passed by environment variable only; it is never printed or written to a log.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
OUT="$ROOT/artifacts/p3-x-fixture-probe"
WORK="$ROOT/.cache/x-fixture-probe"
SRC="$ROOT/scripts/ci/x-fixture-probe"
APK="$WORK/fixture.apk"
PKG="com.p3probe.fixture"
SERVICE=".FixtureAutofillService"
BUILD_LOG="02-build.txt"
mkdir -p "$OUT" "$WORK"
LAST_OUT=""
LAST_RC=0

# run <file> <argv...>: logs "$ <argv>", the output and the exit code. Stdin is closed so adb cannot swallow it.
# RUN_SECS sets the bound (default 60 s) for one call.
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

# need <argv...>: a build command. A non-zero exit is logged and returns 1, so the build stops there.
need() {
  run "$BUILD_LOG" "$@"
  if [ "$LAST_RC" -ne 0 ]; then
    echo "build stopped: $1 exited $LAST_RC" >> "$OUT/$BUILD_LOG"
    return 1
  fi
  return 0
}

sdk_mode() {
  local F=01-sdk.txt
  local SDK BT="" JAR="" name
  if [ -n "${ANDROID_HOME:-}" ]; then
    SDK="$ANDROID_HOME"
  elif [ -n "${ANDROID_SDK_ROOT:-}" ]; then
    SDK="$ANDROID_SDK_ROOT"
  else
    SDK=/usr/local/lib/android/sdk
  fi
  echo "sdk root (ANDROID_HOME, then ANDROID_SDK_ROOT, then the runner default): $SDK" >> "$OUT/$F"

  run "$F" ls -1 "$SDK/build-tools"
  for name in $(ls -1 "$SDK/build-tools" 2>/dev/null | sort -V); do
    run "$F" ls -1 "$SDK/build-tools/$name"
  done
  run "$F" ls -1 "$SDK/platforms"
  RUN_SECS=120 run "$F" find "$SDK" -name android.jar
  shellrun "$F" "command -v openssl"

  # Newest build-tools that has all four tools, and newest platform that has android.jar.
  for name in $(ls -1 "$SDK/build-tools" 2>/dev/null | sort -V -r); do
    if [ -z "$BT" ] && [ -f "$SDK/build-tools/$name/aapt2" ] && [ -f "$SDK/build-tools/$name/d8" ] \
      && [ -f "$SDK/build-tools/$name/apksigner" ] && [ -f "$SDK/build-tools/$name/zipalign" ]; then
      BT="$SDK/build-tools/$name"
    fi
  done
  for name in $(ls -1 "$SDK/platforms" 2>/dev/null | sort -V -r); do
    if [ -z "$JAR" ] && [ -f "$SDK/platforms/$name/android.jar" ]; then
      JAR="$SDK/platforms/$name/android.jar"
    fi
  done
  echo "selected build-tools: ${BT:-NONE}" >> "$OUT/$F"
  echo "selected android.jar: ${JAR:-NONE}" >> "$OUT/$F"
  if [ -z "$BT" ] || [ -z "$JAR" ]; then
    echo "build not run: no build-tools with all four tools, or no android.jar" >> "$OUT/$F"
    return 0
  fi

  local BUILD="$WORK/build"
  rm -rf "$BUILD" "$APK"
  mkdir -p "$BUILD/classes" "$BUILD/dex"
  echo "build tools: $BT" >> "$OUT/$BUILD_LOG"
  echo "platform: $JAR" >> "$OUT/$BUILD_LOG"
  run "$BUILD_LOG" javac -version
  run "$BUILD_LOG" "$BT/aapt2" version

  need "$BT/aapt2" compile --dir "$SRC/res" -o "$BUILD/res.zip" || return 0
  need "$BT/aapt2" link -o "$BUILD/base.apk" -I "$JAR" --manifest "$SRC/AndroidManifest.xml" \
    --min-sdk-version 26 --target-sdk-version 34 --version-code 1 --version-name 0.1 "$BUILD/res.zip" || return 0

  find "$SRC/src" -name '*.java' | sort > "$BUILD/sources.txt"
  need javac --release 17 -classpath "$JAR" -d "$BUILD/classes" @"$BUILD/sources.txt" || return 0
  local CLASSES=()
  mapfile -t CLASSES < <(find "$BUILD/classes" -name '*.class' | sort)
  need "$BT/d8" --release --min-api 26 --lib "$JAR" --output "$BUILD/dex" "${CLASSES[@]}" || return 0
  need zip -j "$BUILD/base.apk" "$BUILD/dex/classes.dex" || return 0
  need "$BT/zipalign" -f -p 4 "$BUILD/base.apk" "$BUILD/aligned.apk" || return 0

  # The password is generated and masked before its first use. It is passed to apksigner and keytool by env name.
  P3_KS_PASS="$(openssl rand -hex 12 2>/dev/null || true)"
  if [ -z "$P3_KS_PASS" ]; then
    echo "build stopped: no keystore password (openssl rand failed)" >> "$OUT/$BUILD_LOG"
    return 0
  fi
  echo "::add-mask::$P3_KS_PASS"
  export P3_KS_PASS
  echo "keystore password: generated and masked, passed as env P3_KS_PASS (value not recorded)" >> "$OUT/$BUILD_LOG"

  need keytool -genkeypair -keystore "$BUILD/probe.jks" -storetype PKCS12 -alias p3probe \
    -keyalg RSA -keysize 2048 -validity 2 -dname "CN=p3probe fixture" \
    -storepass:env P3_KS_PASS -keypass:env P3_KS_PASS || return 0
  need "$BT/apksigner" sign --ks "$BUILD/probe.jks" --ks-key-alias p3probe \
    --ks-pass env:P3_KS_PASS --key-pass env:P3_KS_PASS --out "$BUILD/fixture.apk" "$BUILD/aligned.apk" || return 0

  mv "$BUILD/fixture.apk" "$APK"
  run "$BUILD_LOG" "$BT/apksigner" verify --verbose "$APK"
  run "$BUILD_LOG" stat -c "apk size bytes: %s" "$APK"
  shellrun "$BUILD_LOG" "sha256sum '$APK'"
  run "$BUILD_LOG" "$BT/aapt2" dump badging "$APK"
  echo "build finished" >> "$OUT/$BUILD_LOG"
}

emulator_mode() {
  local F=01-identity.txt
  local was_on=""
  RUN_SECS=300 run "$F" adb wait-for-device
  for _ in $(seq 1 120); do
    [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && break
    sleep 2
  done
  run "$F" adb shell id
  run "$F" adb shell getprop ro.build.type
  run "$F" adb shell getprop ro.build.version.sdk

  F=02-install-launch.txt
  if [ ! -f "$APK" ]; then
    echo "no APK at the expected path: the sdk step did not build it" >> "$OUT/$F"
  fi
  RUN_SECS=120 run "$F" adb install "$APK"
  run "$F" adb shell am start -n "$PKG/.MainActivity"
  sleep 6
  shellrun "$F" "adb logcat -d -s P3FIX:V | grep P3FIX"

  F=03-root-sentinel.txt
  run "$F" adb root
  RUN_SECS=120 run "$F" adb wait-for-device
  run "$F" adb shell ls "/data/data/$PKG/files"
  run "$F" adb shell cat "/data/data/$PKG/files/sentinel.txt"

  F=04-backup.txt
  run "$F" adb shell bmgr enabled
  was_on="$LAST_OUT"
  run "$F" adb shell bmgr enable true
  run "$F" adb shell bmgr enabled
  run "$F" adb shell bmgr list transports
  RUN_SECS=120 run "$F" adb shell bmgr backupnow "$PKG"
  shellrun "$F" "adb shell dumpsys backup | head -80"
  shellrun "$F" "adb shell 'find /data/data/com.android.localtransport /data/backup /data/cache/backup* -maxdepth 4 2>/dev/null | head -50'"
  RUN_SECS=120 run "$F" adb shell bmgr backupnow com.android.settings

  F=05-autofill.txt
  run "$F" adb shell settings put secure autofill_service "$PKG/$SERVICE"
  run "$F" adb shell settings get secure autofill_service
  shellrun "$F" "adb shell dumpsys autofill | head -80"

  F=06-restore.txt
  run "$F" adb shell settings put secure autofill_service null
  run "$F" adb shell settings get secure autofill_service
  case "$was_on" in
    *"currently enabled"*)
      echo "backup manager was on at start: no restore" >> "$OUT/$F"
      ;;
    *)
      echo "backup manager was not on at start: restoring with bmgr enable false" >> "$OUT/$F"
      run "$F" adb shell bmgr enable false
      ;;
  esac
  RUN_SECS=120 run "$F" adb uninstall "$PKG"
}

case "${1:-}" in
  sdk) sdk_mode ;;
  emulator) emulator_mode ;;
  *) echo "usage: x-fixture-probe.sh sdk | emulator" >&2 ;;
esac

echo "x-fixture-probe: ${1:-none} done, $(find "$OUT" -type f | wc -l) file(s) in $OUT"
exit 0
