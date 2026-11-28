#!/usr/bin/env bash
# Probe-only round 11 (G2 retry, password field fix). Joplin WebDAV target /remote.php/dav/files/qa-owner/Joplin (root pre-created by MKCOL).
# Fixes from round 9: the username field is cleared and verified before saving; the check-config result is captured
# right after the tap; the drawer is verified open before the Synchronize tap; a geolocation prompt is dismissed.
# Every tap is preceded by a UI dump and screenshot. Logcat is cleared right before sync.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/probe-output/round11"
mkdir -p "$OUT"
log() { printf '%s\n' "$*" | tee -a "$OUT/actions.log"; }
step=0
dump() {
  step=$((step + 1)); local n; n="$(printf '%02d' "$step")-$1"
  adb shell uiautomator dump /sdcard/w.xml >/dev/null 2>&1
  adb pull /sdcard/w.xml "$OUT/$n.xml" >/dev/null 2>&1
  adb exec-out screencap -p > "$OUT/$n.png" 2>/dev/null
  echo "$n"
}
center() { python3 "$ROOT/probe/uinode.py" "$OUT/$1.xml" "$2" "$3"; }
texts() { grep -oE 'text="[^"]+"' "$OUT/$1.xml" | grep -v 'text=""' | tr '\n' ' '; }
tap_after_dump() { # $1 label, $2 mode, $3 value
  local n; n="$(dump "before-tap-$1")"
  local c; c="$(center "$n" "$2" "$3")"
  if [ "$c" = "NOTFOUND" ]; then log "tap-miss $2=$3 (dump $n)"; return 1; fi
  adb shell input tap $c; log "tap $2=$3 at $c (dump $n)"; return 0
}
# The drawer items exist in the hierarchy even when the drawer is closed, so their bounds cannot prove it is open.
# When the drawer opens, the first note title moves from x=16 to x=266 (round 4 dumps). Use that to confirm.
drawer_open() { # $1 dump name
  local x; x="$(grep -oE 'text="1\. Welcome to Joplin!"[^>]*bounds="\[[0-9]+,' "$OUT/$1.xml" | grep -oE '\[[0-9]+,' | tr -d '[,')"
  [ -n "$x" ] && [ "$x" -ge 100 ]
}
open_drawer() {
  local n
  for _ in 1 2 3; do
    n="$(dump drawer-before-toggle)"
    if drawer_open "$n"; then log "drawer already open (dump $n)"; return 0; fi
    adb shell input tap 26 50; sleep 2
    n="$(dump drawer-check)"
    if drawer_open "$n"; then log "drawer open (dump $n)"; return 0; fi
  done
  log "drawer not confirmed open"; return 1
}

adb wait-for-device
APK_DIR="$(cat "${RUNNER_TEMP:-/tmp}/p3-apk-dir")"
adb install -r "$APK_DIR/joplin-v3.7.12.apk" > "$OUT/install-joplin.txt" 2>&1; log "install joplin: $(tail -1 "$OUT/install-joplin.txt")"

adb shell am start -n net.cozic.joplin/.MainActivity >/dev/null 2>&1; sleep 10
open_drawer && tap_after_dump drawer-configuration text Configuration && sleep 4
tap_after_dump configuration-synchronization text Synchronization && sleep 4
tap_after_dump sync-target-dropdown text "(None)" && sleep 2
tap_after_dump sync-target-webdav text WebDAV && sleep 3
n="$(dump settings-webdav-form)"; log "webdav form texts: $(texts "$n")"
mapfile -t F < <(python3 "$ROOT/probe/uinode.py" "$OUT/$n.xml" classall android.widget.EditText)
log "webdav EditText centres: ${#F[@]}"
if [ "${#F[@]}" -ge 3 ]; then
  adb shell input tap ${F[0]}; sleep 1
  adb shell input keyevent KEYCODE_MOVE_END; adb shell input keyevent 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67
  adb shell input text 'http://10.0.2.2:8080/remote.php/dav/files/qa-owner/Joplin'; sleep 1
  adb shell input tap ${F[1]}; sleep 1
  adb shell input keyevent KEYCODE_MOVE_END; adb shell input keyevent 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67
  adb shell input text 'qa-owner'; sleep 1
  n="$(dump username-check)"
  if grep -q 'text="qa-owner"' "$OUT/$n.xml"; then log "username field reads qa-owner exactly (dump $n)"; else log "username field NOT exact (dump $n)"; fi
  # Round 10 failure: the keyboard covered the password field, so the tap went to the keyboard and the saved
  # password was empty (Joplin then logged NotAuthenticated). Close the keyboard, re-read positions, then tap.
  adb shell input keyevent 4; sleep 2
  n="$(dump password-pre)"
  mapfile -t G < <(python3 "$ROOT/probe/uinode.py" "$OUT/$n.xml" classall android.widget.EditText)
  log "password-pre EditText centres: ${#G[@]} (${G[*]})"
  adb shell input tap ${G[2]}; sleep 1; adb shell input text "${OWNER_PASSWORD:-}"; sleep 1
  n="$(dump password-typed)"
  pwtext="$(grep -oE 'class="android.widget.EditText"[^>]*' "$OUT/$n.xml" | sed -n 3p | grep -oE 'text="[^"]*"')"
  log "password field after typing: length of masked text attribute = $(echo "$pwtext" | sed -E 's/^text="(.*)"$/\1/' | wc -c | tr -d ' ') chars incl. newline (password value not logged)"
  log "typed WebDAV URL, account and password (password not logged)"
  adb shell input keyevent 4; sleep 1                                        # close the keyboard only
  adb shell input tap 70 50; sleep 3                                         # save icon in the header
  n="$(dump settings-saved)"; log "settings-saved texts: $(texts "$n")"
  tap_after_dump check-sync-configuration text "CHECK SYNCHRONIZATION CONFIGURATION" && sleep 1
  n="$(dump check-config-result)"; log "check-config result texts: $(texts "$n")"
  sleep 4; n="$(dump check-config-later)"; log "check-config later texts: $(texts "$n")"
fi

# Back to the main list (two back taps), then open the drawer and Synchronize.
adb shell input tap 26 50; sleep 2; adb shell input tap 26 50; sleep 2
adb logcat -c
if open_drawer && tap_after_dump synchronize text Synchronize; then
  sleep 3; n="$(dump after-tap-synchronize)"
  if [ "$(center "$n" text 'Save geolocation?')" != "NOTFOUND" ]; then tap_after_dump geolocation-no text No; fi
  log "sync triggered at $(date -u +%H:%M:%S)"
  for i in $(seq 1 12); do
    sleep 5
    code="$(curl -sS --max-time 10 -o "$OUT/propfind-$i.xml" -w '%{http_code}' -u "qa-owner:${OWNER_PASSWORD:-}" -X PROPFIND -H 'Depth: 1' "http://127.0.0.1:8080/remote.php/dav/files/qa-owner/Joplin/")"
    names="$(grep -oE '<d:href>[^<]+</d:href>' "$OUT/propfind-$i.xml" 2>/dev/null | sed -E 's#</?d:href>##g' | sed 's#.*/Joplin/##' | grep -v '^$' | tr '\n' ' ')"
    log "poll $i HTTP $code entries: $names"
    if echo "$names" | grep -qE 'info\.json|\.sync/|locks/|\.resource/'; then log "G2 marker present at poll $i"; break; fi
  done
  n="$(dump after-sync)"; log "after-sync texts: $(texts "$n")"
else
  log "drawer or Synchronize not confirmed; sync not triggered"
fi
adb logcat -d | grep -E "ReactNativeJS|net\.cozic\.joplin" | grep -viE "password|token|authorization" > "$OUT/logcat-joplin-sync.txt" 2>/dev/null
log "round 11 complete"
