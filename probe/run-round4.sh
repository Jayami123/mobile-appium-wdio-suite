#!/usr/bin/env bash
# Probe-only round 4. Installs both APKs, reaches the Nextcloud Login Flow v2 page, opens the Joplin drawer and
# Configuration. No credentials typed yet. Coordinates for the WebView button come from the round 3 screenshot.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/probe-output/round4"
mkdir -p "$OUT"
log() { printf '%s\n' "$*" | tee -a "$OUT/actions.log"; }
dump() {
  adb shell uiautomator dump /sdcard/w.xml >/dev/null 2>&1
  adb pull /sdcard/w.xml "$OUT/$1.xml" >/dev/null 2>&1
  adb exec-out screencap -p > "$OUT/$1.png" 2>/dev/null
}
center() { python3 "$ROOT/probe/uinode.py" "$OUT/$1.xml" "$2" "$3"; }
tap_node() {
  local c; c="$(center "$1" "$2" "$3")"
  if [ "$c" = "NOTFOUND" ]; then log "tap-miss: $2=$3 in $1"; return 1; fi
  adb shell input tap $c; log "tap: $2=$3 at $c"; return 0
}
texts() { grep -oE 'text="[^"]+"' "$OUT/$1.xml" | grep -v 'text=""' | tr '\n' ' '; }

adb wait-for-device
APK_DIR="$(cat "${RUNNER_TEMP:-/tmp}/p3-apk-dir")"
for apk in nextcloud-files-generic-350010090.apk joplin-v3.7.12.apk; do
  adb install -r "$APK_DIR/$apk" > "$OUT/install-${apk%.apk}.txt" 2>&1
  log "install ${apk%.apk}: $(tail -1 "$OUT/install-${apk%.apk}.txt")"
done

# Nextcloud: first run -> Log in -> server address -> Login Flow v2 page
adb shell am start -n com.nextcloud.client/com.nmc.android.ui.LauncherActivity >/dev/null 2>&1
sleep 8; dump nc-1-start
tap_node nc-1-start id com.nextcloud.client:id/login && sleep 4 && dump nc-2-serverscreen
c="$(center nc-2-serverscreen class android.widget.EditText)"
if [ "$c" != "NOTFOUND" ]; then
  adb shell input tap $c; sleep 1; adb shell input text 'http://10.0.2.2:8080'; sleep 1
  adb shell input keyevent 66; log "server address submitted (ENTER)"
  sleep 20; dump nc-3-flow
  log "nc-3-flow texts: $(texts nc-3-flow)"
  # The Log in button on the WebView page, at the position seen in the round 3 screenshot.
  adb shell input tap 160 626; log "tap: WebView Log in button at 160 626 (screenshot coordinate)"
  sleep 10; dump nc-4-loginform
  log "nc-4-loginform texts: $(texts nc-4-loginform)"
fi

# Joplin: welcome -> drawer toggle -> Configuration
adb shell am start -n net.cozic.joplin/.MainActivity >/dev/null 2>&1
sleep 10; dump joplin-1-start
adb shell input tap 26 50; log "tap: Joplin drawer toggle at 26 50 (bounds of the focused top-left node)"
sleep 2; dump joplin-2-drawer
if tap_node joplin-2-drawer text Configuration; then
  sleep 5; dump joplin-3-config
  log "joplin-3-config texts: $(texts joplin-3-config)"
fi
adb logcat -d -t 3000 | grep -viE "password|token|secret|authorization" > "$OUT/logcat-redacted.txt" 2>/dev/null
log "round 4 complete"
