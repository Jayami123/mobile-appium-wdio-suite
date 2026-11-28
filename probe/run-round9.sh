#!/usr/bin/env bash
# Probe-only round 9 (G2). Joplin WebDAV target /remote.php/dav/files/qa-owner/Joplin (root pre-created by MKCOL).
# Every tap is preceded by a UI dump and screenshot. Logcat is cleared before sync and filtered after.
# Sync is triggered from the drawer's Synchronize item (the main screen has no sync button in this build).
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/probe-output/round9"
mkdir -p "$OUT"
log() { printf '%s\n' "$*" | tee -a "$OUT/actions.log"; }
step="0"
dump() { # $1 name: dump + screenshot, always before a tap or after an action
  step=$((step + 1)); local n; n="$(printf '%02d' $step)-$1"
  adb shell uiautomator dump /sdcard/w.xml >/dev/null 2>&1
  adb pull /sdcard/w.xml "$OUT/$n.xml" >/dev/null 2>&1
  adb exec-out screencap -p > "$OUT/$n.png" 2>/dev/null
  echo "$n"
}
center() { python3 "$ROOT/probe/uinode.py" "$OUT/$1.xml" "$2" "$3"; }
texts() { grep -oE 'text="[^"]+"' "$OUT/$1.xml" | grep -v 'text=""' | tr '\n' ' '; }
# Dump the current screen, confirm the target is on it, then tap it.
tap_after_dump() { # $1 label, $2 mode, $3 value
  local n; n="$(dump "before-tap-$1")"
  local c; c="$(center "$n" "$2" "$3")"
  if [ "$c" = "NOTFOUND" ]; then log "tap-miss $2=$3 (dump $n)"; return 1; fi
  adb shell input tap $c; log "tap $2=$3 at $c (dump $n)"; return 0
}

adb wait-for-device
APK_DIR="$(cat "${RUNNER_TEMP:-/tmp}/p3-apk-dir")"
adb install -r "$APK_DIR/joplin-v3.7.12.apk" > "$OUT/install-joplin.txt" 2>&1; log "install joplin: $(tail -1 "$OUT/install-joplin.txt")"

adb shell am start -n net.cozic.joplin/.MainActivity >/dev/null 2>&1; sleep 10
adb shell input tap 26 50; sleep 2                                      # drawer toggle (bounds of top-left node)
tap_after_dump drawer-configuration text Configuration && sleep 4
tap_after_dump configuration-synchronization text Synchronization && sleep 4
tap_after_dump sync-target-dropdown text "(None)" && sleep 2
tap_after_dump sync-target-webdav text WebDAV && sleep 3
n="$(dump settings-webdav-form)"; log "webdav form texts: $(texts "$n")"
mapfile -t F < <(python3 "$ROOT/probe/uinode.py" "$OUT/$n.xml" classall android.widget.EditText)
log "webdav EditText centres: ${#F[@]}"
if [ "${#F[@]}" -ge 3 ]; then
  adb shell input tap ${F[0]}; sleep 1; adb shell input text 'http://10.0.2.2:8080/remote.php/dav/files/qa-owner/Joplin'; sleep 1
  adb shell input tap ${F[1]}; sleep 1; adb shell input text 'qa-owner'; sleep 1
  adb shell input tap ${F[2]}; sleep 1; adb shell input text "${OWNER_PASSWORD:-}"; sleep 1
  log "typed WebDAV URL, account and password (password not logged)"
  adb shell input keyevent 4; sleep 1                                   # close the keyboard only
  adb shell input tap 70 50; sleep 3                                    # save icon in the header
  n="$(dump settings-saved)"; log "settings-saved texts: $(texts "$n")"
  tap_after_dump check-sync-configuration text "CHECK SYNCHRONIZATION CONFIGURATION" && sleep 3
  n="$(dump check-config-result)"; log "check-config result texts: $(texts "$n")"
fi

# Back to the main list, then Synchronize from the drawer. Logcat is cleared right before the tap.
adb shell input tap 26 50; sleep 2; adb shell input tap 26 50; sleep 2
adb shell input tap 26 50; sleep 2
n="$(dump before-sync-drawer)"
adb logcat -c
if tap_after_dump synchronize text Synchronize; then
  log "sync triggered at $(date -u +%H:%M:%S)"
  for i in $(seq 1 12); do
    sleep 5
    code="$(curl -sS --max-time 10 -o "$OUT/propfind-$i.xml" -w '%{http_code}' -u "qa-owner:${OWNER_PASSWORD:-}" -X PROPFIND -H 'Depth: 1' "http://127.0.0.1:8080/remote.php/dav/files/qa-owner/Joplin/")"
    names="$(grep -oE '<d:href>[^<]+</d:href>' "$OUT/propfind-$i.xml" 2>/dev/null | sed -E 's#</?d:href>##g' | sed 's#.*/Joplin/##' | tr '\n' ' ')"
    log "poll $i HTTP $code entries: $names"
    if echo "$names" | grep -qE 'info\.json|\.sync/|locks/|\.resource/'; then log "G2 marker present at poll $i"; break; fi
  done
  n="$(dump after-sync)"; log "after-sync texts: $(texts "$n")"
fi
adb logcat -d | grep -E "ReactNativeJS|net\.cozic\.joplin" | grep -viE "password|token|authorization" > "$OUT/logcat-joplin-sync.txt" 2>/dev/null
log "round 9 complete"
