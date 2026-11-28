#!/usr/bin/env bash
# Probe-only round 6. Nextcloud: submit the Login Flow v2 form with ENTER and capture the grant page.
# Joplin: set Synchronization target to WebDAV, enter the harness WebDAV endpoint and owner account, run Synchronize.
# The owner password is read from the environment (exported in-process by read-creds.mjs) and never logged.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/probe-output/round8"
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
edits() { grep -oE 'class="android.widget.EditText"[^>]*bounds="[^"]+"' "$OUT/$1.xml" | grep -oE 'bounds="[^"]+"' | tr '\n' ' '; }

adb wait-for-device
APK_DIR="$(cat "${RUNNER_TEMP:-/tmp}/p3-apk-dir")"
for apk in nextcloud-files-generic-350010090.apk joplin-v3.7.12.apk; do
  adb install -r "$APK_DIR/$apk" > "$OUT/install-${apk%.apk}.txt" 2>&1
  log "install ${apk%.apk}: $(tail -1 "$OUT/install-${apk%.apk}.txt")"
done

# Nextcloud: reach the form again, type, submit with ENTER on the keyboard.
adb shell am start -n com.nextcloud.client/com.nmc.android.ui.LauncherActivity >/dev/null 2>&1
sleep 8; dump nc-1-start
tap_node nc-1-start id com.nextcloud.client:id/login && sleep 4 && dump nc-2-serverscreen
c="$(center nc-2-serverscreen class android.widget.EditText)"
if [ "$c" != "NOTFOUND" ]; then
  adb shell input tap $c; sleep 1; adb shell input text 'http://10.0.2.2:8080'; sleep 1
  adb shell input keyevent 66; sleep 20
  adb shell input tap 160 626; sleep 10
  adb shell input tap 160 313; sleep 1; adb shell input text 'qa-owner'
  adb shell input tap 160 362; sleep 1; adb shell input text "${OWNER_PASSWORD:-}"; log "typed account and password (password not logged)"
  adb shell input keyevent 66; log "submitted login form with ENTER"
  sleep 20; dump nc-3-after-submit; adb shell input tap 160 477; log "tap: Grant access at 160 477 (screenshot coordinate)"; sleep 12; dump nc-4-after-grant; log "nc-4-after-grant texts: $(texts nc-4-after-grant)"
  log "nc-3-after-submit texts: $(texts nc-3-after-submit)"
fi

# Joplin: Synchronization target -> WebDAV -> endpoint and account -> Synchronize.
adb shell am start -n net.cozic.joplin/.MainActivity >/dev/null 2>&1
sleep 10; adb shell input tap 26 50; sleep 2; dump joplin-1-drawer
tap_node joplin-1-drawer text Configuration && sleep 4 && dump joplin-2-config && tap_node joplin-2-config text Synchronization && sleep 4
dump joplin-3-sync
tap_node joplin-3-sync text "(None)" && sleep 2 && dump joplin-4-targets && tap_node joplin-4-targets text WebDAV && sleep 3
dump joplin-5-webdav
log "joplin-5-webdav edit fields: $(edits joplin-5-webdav)"
log "joplin-5-webdav texts: $(texts joplin-5-webdav)"
mapfile -t F < <(python3 "$ROOT/probe/uinode.py" "$OUT/joplin-5-webdav.xml" classall android.widget.EditText)
log "joplin-5-webdav EditText centres: ${#F[@]}"
if [ "${#F[@]}" -ge 3 ]; then
  adb shell input tap ${F[0]}; sleep 1; adb shell input text 'http://10.0.2.2:8080/remote.php/webdav/'; sleep 1
  adb shell input tap ${F[1]}; sleep 1; adb shell input text 'qa-owner'; sleep 1
  adb shell input tap ${F[2]}; sleep 1; adb shell input text "${OWNER_PASSWORD:-}"; sleep 1
  log "typed WebDAV endpoint, account and password (password not logged)"
  # Save the settings with the save icon in the header (seen at 70 50 in the round 7 screenshot).
  adb shell input tap 70 50; sleep 3; dump joplin-6-saved
  log "joplin-6-saved texts: $(texts joplin-6-saved)"
  # Back arrow (24 50) twice: Synchronization -> Configuration -> main notes list.
  adb shell input tap 26 50; sleep 2; adb shell input tap 26 50; sleep 2
  dump joplin-7-main
  # Drawer toggle on the main list, then Synchronize.
  adb shell input tap 26 50; sleep 2; dump joplin-8-drawer
  if tap_node joplin-8-drawer text Synchronize; then
    sleep 90; dump joplin-9-after-sync
    log "joplin-9-after-sync texts: $(texts joplin-9-after-sync)"
  fi
fi

# G5 primitives observed with plain adb (no interaction). Output recorded as-is.
adb shell dumpsys gfxinfo net.cozic.joplin 2>&1 | head -12 > "$OUT/g5-gfxinfo-joplin.txt"
adb shell dumpsys gfxinfo com.nextcloud.client 2>&1 | head -12 > "$OUT/g5-gfxinfo-nextcloud.txt"
adb shell dumpsys meminfo net.cozic.joplin 2>&1 | head -20 > "$OUT/g5-meminfo-joplin.txt"
adb shell dumpsys meminfo com.nextcloud.client 2>&1 | head -20 > "$OUT/g5-meminfo-nextcloud.txt"
adb shell dumpsys deviceidle force-idle 2>&1 > "$OUT/g5-deviceidle.txt"
adb emu gsm call 5551234 > "$OUT/g5-gsm-call.txt" 2>&1
sleep 3; adb emu gsm cancel 5551234 >/dev/null 2>&1
adb shell dumpsys deviceidle unforce >/dev/null 2>&1
adb logcat -d -t 3000 | grep -viE "password|token|secret|authorization" > "$OUT/logcat-redacted.txt" 2>/dev/null
log "round 8 complete"
