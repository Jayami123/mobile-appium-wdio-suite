#!/usr/bin/env bash
# Probe-only round 12 (G4 conflict UX, run after G2 passed in round 11).
# 1. Configure Joplin WebDAV (same steps as round 11) and Synchronize: the five Welcome notes reach the server.
# 2. Server-side change (runner, WebDAV): retitle the Welcome note "1. Welcome to Joplin!" and bump updated_time.
# 3. In-app change to the same note's title, without syncing in between.
# 4. Synchronize again and capture how Joplin presents the conflict.
# Every tap is preceded by a UI dump and screenshot. Passwords are never logged.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/probe-output/round12"
G4="$ROOT/probe-output/g4"
mkdir -p "$OUT" "$G4"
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
tap_after_dump() {
  local n; n="$(dump "before-tap-$1")"
  local c; c="$(center "$n" "$2" "$3")"
  if [ "$c" = "NOTFOUND" ]; then log "tap-miss $2=$3 (dump $n)"; return 1; fi
  adb shell input tap $c; log "tap $2=$3 at $c (dump $n)"; return 0
}
drawer_open() { local x; x="$(grep -oE 'text="1\. Welcome to Joplin!"[^>]*bounds="\[[0-9]+,' "$OUT/$1.xml" | grep -oE '\[[0-9]+,' | tr -d '[,')"; [ -n "$x" ] && [ "$x" -ge 100 ]; }
open_drawer() {
  local n
  for _ in 1 2 3; do
    n="$(dump drawer-before-toggle)"; if drawer_open "$n"; then log "drawer already open ($n)"; return 0; fi
    adb shell input tap 26 50; sleep 2
    n="$(dump drawer-check)"; if drawer_open "$n"; then log "drawer open ($n)"; return 0; fi
  done
  log "drawer not confirmed open"; return 1
}
clear_field_and_type() { # $1 x, $2 y, $3 text
  adb shell input tap "$1" "$2"; sleep 1
  adb shell input keyevent KEYCODE_MOVE_END
  adb shell input keyevent 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67 67
  adb shell input text "$3"; sleep 1
}
sync_from_drawer() {
  if open_drawer && tap_after_dump synchronize text Synchronize; then log "sync started at $(date -u +%H:%M:%S)"; return 0; fi
  log "sync not started"; return 1
}

adb wait-for-device
APK_DIR="$(cat "${RUNNER_TEMP:-/tmp}/p3-apk-dir")"
adb install -r "$APK_DIR/joplin-v3.7.12.apk" > "$OUT/install-joplin.txt" 2>&1; log "install joplin: $(tail -1 "$OUT/install-joplin.txt")"

# 1. WebDAV settings (as in round 11)
adb shell am start -n net.cozic.joplin/.MainActivity >/dev/null 2>&1; sleep 10
open_drawer && tap_after_dump drawer-configuration text Configuration && sleep 4
tap_after_dump configuration-synchronization text Synchronization && sleep 4
tap_after_dump sync-target-dropdown text "(None)" && sleep 2
tap_after_dump sync-target-webdav text WebDAV && sleep 3
n="$(dump settings-webdav-form)"
mapfile -t F < <(python3 "$ROOT/probe/uinode.py" "$OUT/$n.xml" classall android.widget.EditText)
if [ "${#F[@]}" -ge 3 ]; then
  clear_field_and_type ${F[0]%% *} ${F[0]##* } 'http://10.0.2.2:8080/remote.php/dav/files/qa-owner/Joplin'
  clear_field_and_type ${F[1]%% *} ${F[1]##* } 'qa-owner'
  adb shell input keyevent 4; sleep 2
  n="$(dump password-pre)"
  mapfile -t G < <(python3 "$ROOT/probe/uinode.py" "$OUT/$n.xml" classall android.widget.EditText)
  adb shell input tap ${G[2]%% *} ${G[2]##* }; sleep 1; adb shell input text "${OWNER_PASSWORD:-}"; sleep 1
  log "typed WebDAV URL, account and password (password not logged)"
  adb shell input keyevent 4; sleep 1
  adb shell input tap 70 50; sleep 3
  n="$(dump settings-saved)"; log "settings-saved texts: $(texts "$n")"
  adb shell input tap 26 50; sleep 2; adb shell input tap 26 50; sleep 2
fi

# 2. First sync: the Welcome notes reach the server.
adb logcat -c
sync_from_drawer
for i in $(seq 1 18); do
  sleep 5
  curl -sS --max-time 10 -o "$G4/listing-sync1.xml" -u "qa-owner:${OWNER_PASSWORD:-}" -X PROPFIND -H 'Depth: 1' "http://127.0.0.1:8080/remote.php/dav/files/qa-owner/Joplin/" -w '' >/dev/null
  if [ "$(grep -c '\.md</d:href>' "$G4/listing-sync1.xml" 2>/dev/null)" -ge 5 ]; then log "sync1: 5 or more note files on server at poll $i"; break; fi
done

# 3. Server-side change to the Welcome note titled "1. Welcome to Joplin!" (runner, WebDAV). Bodies are not logged.
hrefs="$(grep -oE '<d:href>[^<]+\.md</d:href>' "$G4/listing-sync1.xml" | sed -E 's#</?d:href>##g')"
target=""
while read -r href; do
  [ -z "$href" ] && continue
  curl -sS --max-time 10 -o "$G4/note.md" -u "qa-owner:${OWNER_PASSWORD:-}" "http://127.0.0.1:8080$href"
  if [ "$(head -1 "$G4/note.md" | tr -d '\r')" = "1. Welcome to Joplin!" ]; then target="$href"; cp "$G4/note.md" "$G4/note-before.md"; break; fi
done <<< "$hrefs"
if [ -n "$target" ]; then
  sed -e '1s/.*/1. Welcome to Joplin (remote edit)/' -e "s/^updated_time: .*/updated_time: $(date -u +%Y-%m-%dT%H:%M:%S.000Z)/" "$G4/note-before.md" > "$G4/note-remote.md"
  code="$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' -u "qa-owner:${OWNER_PASSWORD:-}" -X PUT --data-binary @"$G4/note-remote.md" "http://127.0.0.1:8080$target")"
  log "server-side PUT of the Welcome note: HTTP $code"
  curl -sS --max-time 10 -o "$G4/note-after-put.md" -u "qa-owner:${OWNER_PASSWORD:-}" "http://127.0.0.1:8080$target"
  log "server-side title now: $(head -1 "$G4/note-after-put.md" | tr -d '\r')"
else
  log "Welcome note not found on server for the G4 change"
fi

# 4. In-app change to the same note's title, not yet synced.
# The sync left the main list on screen; open the note from the list (no Back presses here: Back on the list exits the app).
if tap_after_dump welcome-note-open text "1. Welcome to Joplin!"; then
  sleep 4; n="$(dump note-editor)"
  mapfile -t T < <(python3 "$ROOT/probe/uinode.py" "$OUT/$n.xml" classall android.widget.EditText)
  log "note editor EditText centres: ${#T[@]}"
  if [ "${#T[@]}" -ge 1 ]; then
    clear_field_and_type ${T[0]%% *} ${T[0]##* } '1. Welcome to Joplin (local edit)'
    log "typed local title edit (not synced yet)"
  fi
  adb shell input keyevent 4; sleep 3
fi

# 5. Second sync: capture the conflict presentation.
adb logcat -c
sync_from_drawer
sleep 45
n="$(dump after-second-sync)"; log "after-second-sync texts: $(texts "$n")"
open_drawer && n="$(dump drawer-after-second-sync)" && log "drawer texts: $(texts "$n")"
curl -sS --max-time 10 -o "$G4/listing-sync2.xml" -u "qa-owner:${OWNER_PASSWORD:-}" -X PROPFIND -H 'Depth: 1' "http://127.0.0.1:8080/remote.php/dav/files/qa-owner/Joplin/" -w '' >/dev/null
adb logcat -d | grep -E "ReactNativeJS|net\.cozic\.joplin" | grep -iE "conflict|synchron|sync:|error|Req " | grep -viE "password|token|authorization" > "$OUT/logcat-g4-sync.txt" 2>/dev/null
log "round 12 complete"
