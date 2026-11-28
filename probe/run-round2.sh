#!/usr/bin/env bash
# Probe-only round 2. Nextcloud reachability through the app UI (no credentials), plus Joplin Configuration screen.
# Every step stores an XML dump and a PNG and appends an action line.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/probe-output/round2"
mkdir -p "$OUT"
log() { printf '%s\n' "$*" | tee -a "$OUT/actions.log"; }
dump() { # $1 name
  adb shell uiautomator dump /sdcard/w.xml >/dev/null 2>&1
  adb pull /sdcard/w.xml "$OUT/$1.xml" >/dev/null 2>&1
  adb exec-out screencap -p > "$OUT/$1.png" 2>/dev/null
}
center() { python3 "$ROOT/probe/uinode.py" "$OUT/$1.xml" "$2" "$3"; }
tap_node() { # $1 dump, $2 mode, $3 value
  local c; c="$(center "$1" "$2" "$3")"
  if [ "$c" = "NOTFOUND" ]; then log "tap-miss: $2=$3 in $1"; return 1; fi
  adb shell input tap $c; log "tap: $2=$3 at $c"; return 0
}

adb wait-for-device
APK_DIR="$(cat "${RUNNER_TEMP:-/tmp}/p3-apk-dir")"
for apk in nextcloud-files-generic-350010090.apk joplin-v3.7.12.apk; do
  adb install -r "$APK_DIR/$apk" > "$OUT/install-${apk%.apk}.txt" 2>&1
  log "install ${apk%.apk}: $(tail -1 "$OUT/install-${apk%.apk}.txt")"
done
# Tool check (round 1 hid the nc error output, so this round records it).
adb shell 'command -v nc; command -v toybox; command -v curl; command -v wget' > "$OUT/tools.txt" 2>&1
adb shell 'toybox nc -h 2>&1 | head -2' >> "$OUT/tools.txt" 2>&1
log "tool check written"
# G1 raw HTTP: request status.php from the emulator; record the status line and body head.
adb shell 'printf "GET /status.php HTTP/1.0\r\nHost: 10.0.2.2\r\n\r\n" | toybox nc -w 8 10.0.2.2 8080' > "$OUT/g1-status-from-emulator.txt" 2>&1
log "g1 raw status.php from emulator, first line: $(head -1 "$OUT/g1-status-from-emulator.txt" | tr -d "")"

adb shell am force-stop com.nextcloud.client
adb shell am start -n com.nextcloud.client/com.nmc.android.ui.LauncherActivity >/dev/null 2>&1
sleep 8; dump nc-1-start
if tap_node nc-1-start id com.nextcloud.client:id/login; then
  sleep 4; dump nc-2-serverscreen
  # The server URL field is the first EditText on the screen.
  c="$(center nc-2-serverscreen class android.widget.EditText)"
  log "server field centre: $c"
  if [ "$c" != "NOTFOUND" ]; then
    adb shell input tap $c; sleep 1
    adb shell input text 'http://10.0.2.2:8080'
    sleep 1; dump nc-3-typed
    if ! tap_node nc-3-typed text Next; then adb shell input keyevent 66; log "submitted with ENTER key"; fi
    sleep 20; dump nc-4-result
    log "nc-4-result texts: $(grep -oE 'text="[^"]+"' "$OUT/nc-4-result.xml" | grep -v 'text=""' | tr '\n' ' ')"
  fi
fi

# Joplin: Configuration screen, to see sync options (no sync performed).
adb shell am force-stop net.cozic.joplin
adb shell am start -n net.cozic.joplin/.MainActivity >/dev/null 2>&1
sleep 10; dump joplin-1-start
if tap_node joplin-1-start text Configuration; then
  sleep 5; dump joplin-2-config
  log "joplin-2-config texts: $(grep -oE 'text="[^"]+"' "$OUT/joplin-2-config.xml" | grep -v 'text=""' | tr '\n' ' ')"
fi

adb logcat -d -t 3000 | grep -viE "password|token|secret|authorization" > "$OUT/logcat-redacted.txt" 2>/dev/null
log "round 2 complete"
