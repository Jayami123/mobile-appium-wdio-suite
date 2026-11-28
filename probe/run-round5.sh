#!/usr/bin/env bash
# Probe-only round 5. Nextcloud: type the harness owner account into the Login Flow v2 form and submit.
# Joplin: open Configuration > Synchronization. Coordinates come from the round 4 screenshots.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/probe-output/round5"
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
log "OWNER_PASSWORD present in env: $([ -n "${OWNER_PASSWORD:-}" ] && echo yes || echo no)"

# Nextcloud: first run -> Log in -> server -> Login Flow v2 -> Log in button -> login form
adb shell am start -n com.nextcloud.client/com.nmc.android.ui.LauncherActivity >/dev/null 2>&1
sleep 8; dump nc-1-start
tap_node nc-1-start id com.nextcloud.client:id/login && sleep 4
# nc-2-serverscreen does not exist yet in this round: dump again to find the server field.
dump nc-2-serverscreen
c="$(center nc-2-serverscreen class android.widget.EditText)"
if [ "$c" != "NOTFOUND" ]; then
  adb shell input tap $c; sleep 1; adb shell input text 'http://10.0.2.2:8080'; sleep 1
  adb shell input keyevent 66; log "server address submitted"
  sleep 20; adb shell input tap 160 626; log "tap: WebView Log in button (screenshot coordinate)"
  sleep 10; dump nc-3-loginform
  adb shell input tap 160 313; sleep 1; adb shell input text 'qa-owner'; log "typed account name (qa-owner)"
  adb shell input tap 160 362; sleep 1; adb shell input text "${OWNER_PASSWORD:-}"; log "typed password (value not logged)"
  adb shell input tap 160 455; log "tap: WebView Log in submit (screenshot coordinate)"
  sleep 15; dump nc-4-after-login
  log "nc-4-after-login texts: $(texts nc-4-after-login)"
else
  log "server field not found in nc-2-serverscreen"
fi

# Joplin: drawer -> Configuration -> Synchronization
adb shell am start -n net.cozic.joplin/.MainActivity >/dev/null 2>&1
sleep 10; adb shell input tap 26 50; sleep 2; dump joplin-1-drawer
if tap_node joplin-1-drawer text Configuration; then
  sleep 4
  dump joplin-2-config
  if tap_node joplin-2-config text Synchronization; then
    sleep 4; dump joplin-3-sync
    log "joplin-3-sync texts: $(texts joplin-3-sync)"
  fi
fi
adb logcat -d -t 3000 | grep -viE "password|token|secret|authorization" > "$OUT/logcat-redacted.txt" 2>/dev/null
log "round 5 complete"
