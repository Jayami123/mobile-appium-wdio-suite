#!/usr/bin/env bash
# Not run for Element X in CI: blocked by PRODUCT BUG P3-EX-BUG-001 (docs/findings/P3-EX-BUG-001-element-x-main-thread-hang-after-login.md). The Bitwarden lane runs it through run-wdio.sh.
# Element X diagnostics, capture only: it changes no timeout, wait or emulator setting. Runs inside the emulator step.
# Usage: ex-diagnostics.sh facts <artifact dir>
#        ex-diagnostics.sh logs <artifact dir> <run start, epoch seconds>
# "logs" runs after passed and failed runs alike, so the two can be compared.
set -uo pipefail
MODE="$1"
ART="$2"

facts() {
  echo "accel-check:"
  timeout 60 "${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}/emulator/emulator" -accel-check 2>&1 || echo "accel-check failed"
  PID="$(pgrep -f 'qemu-system' | head -1)"
  if [ -z "$PID" ]; then
    echo "KVM in use: unknown (no qemu-system process found)"
  elif FDS="$(sudo -n ls -l "/proc/$PID/fd" 2>/dev/null)"; then
    N="$(printf '%s\n' "$FDS" | grep -c 'kvm')"
    echo "KVM in use: $([ "$N" -gt 0 ] && echo yes || echo no) (open kvm handles of the emulator process: $N)"
  else
    echo "KVM in use: unknown (the emulator process handles could not be listed)"
  fi
  echo "emulator cores: $(timeout 20 adb shell nproc | tr -d '\r')"
  echo "emulator $(timeout 20 adb shell grep MemTotal /proc/meminfo | tr -d '\r')"
  echo "runner cores: $(nproc)"
  echo "runner $(grep MemTotal /proc/meminfo)"
}

case "$MODE" in
  facts)
    echo "::group::elementx: emulator facts"
    facts 2>&1 | tee "$ART/emulator-facts.txt"
    echo "::endgroup::"
    ;;
  logs)
    START="$3"
    DIR="$ART/diagnostics"
    mkdir -p "$DIR"
    timeout 60 adb logcat -d -v time > "$DIR/logcat-full.txt" 2>&1 || echo "logcat failed" >> "$DIR/logcat-full.txt"
    timeout 30 adb shell top -n 1 -b > "$DIR/top.txt" 2>&1 || echo "top failed" >> "$DIR/top.txt"
    timeout 20 adb shell cat /proc/loadavg > "$DIR/loadavg.txt" 2>&1 || echo "loadavg failed" >> "$DIR/loadavg.txt"
    # Reading logs only; the harness still starts and stops the containers.
    for NAME in $(docker ps -a --filter name=qa-harness --format '{{.Names}}'); do
      timeout 60 docker logs --timestamps --since "$START" "$NAME" > "$DIR/container-$NAME.log" 2>&1 \
        || echo "docker logs failed" >> "$DIR/container-$NAME.log"
    done
    echo "ex-diagnostics: saved $(find "$DIR" -type f | wc -l) file(s) in $DIR"
    ;;
  *)
    echo "ex-diagnostics: unknown mode $MODE" >&2
    exit 1
    ;;
esac
