#!/usr/bin/env bash
# PROBE ONLY (never merged). SP-15: write the harness CA into the emulator's USER certificate store (U3, unverified method).
# Usage: bash probe/lib/install-ca.sh <artifact-dir>      Always exits 0; the verdict is in <artifact-dir>/sp15.json.
# Only the public CA certificate is handled. Keys are never read. The system store and `adb remount` are not used.
set -uo pipefail
ART="${1:?artifact dir required}"
mkdir -p "$ART"
OUT="$ART/sp15.txt"
: > "$OUT"
say() { printf '%s\n' "$*" | tee -a "$OUT"; }
verdict() { # status reason
  jq -n --arg s "$1" --arg r "$2" --arg h "${HASH:-}" --arg label "${LABEL:-}" '{status:$s,reason:$r,hash:$h,label:$label}' > "$ART/sp15.json"
  say "SP-15 $1: $2"
  exit 0
}

SEED="node_modules/qa-portfolio-harness/.harness/synapse/seed.json"
[ -f "$SEED" ] || verdict NOT_RUN "seed.json not found"
CA="$(jq -r '.tls.caCertPath // empty' "$SEED")"
[ -n "$CA" ] || verdict NOT_RUN "no tls object in seed.json"
[ -f "$CA" ] || verdict NOT_RUN "tls.caCertPath names a file that does not exist"
say "ca file present; names only, no key is read"

HASH="$(openssl x509 -in "$CA" -subject_hash_old -noout 2>>"$OUT" | tr -d '\r')"
[ -n "$HASH" ] || verdict FAIL "ENVIRONMENT: openssl could not compute subject_hash_old"
say "subject_hash_old: $HASH"
openssl x509 -in "$CA" -noout -subject -dates -fingerprint -sha256 2>&1 | tee -a "$OUT" > /dev/null

say "sdk: $(adb shell getprop ro.build.version.sdk | tr -d '\r')  build type: $(adb shell getprop ro.build.type | tr -d '\r')"
DIR=/data/misc/user/0/cacerts-added
say "before: $(adb shell "ls -laZ $DIR 2>&1" | tr -d '\r' | tr '\n' ';')"

ROOT_OUT="$(adb root 2>&1 | tr -d '\r')"
say "adb root: $ROOT_OUT"
adb wait-for-device
case "$(adb shell id 2>&1 | tr -d '\r')" in *uid=0*) ;; *) verdict FAIL "ENVIRONMENT: adb shell is not root ($ROOT_OUT)" ;; esac

adb push "$CA" "/data/local/tmp/$HASH.0" >> "$OUT" 2>&1 || verdict FAIL "ENVIRONMENT: adb push failed"
adb shell "mkdir -p $DIR && cp /data/local/tmp/$HASH.0 $DIR/$HASH.0 && chown system:system $DIR/$HASH.0 && chmod 644 $DIR/$HASH.0 && restorecon $DIR/$HASH.0" >> "$OUT" 2>&1
say "write exit: $?"
adb shell "rm -f /data/local/tmp/$HASH.0" > /dev/null 2>&1

LISTING="$(adb shell "ls -laZ $DIR/$HASH.0 2>&1" | tr -d '\r')"
say "after: $LISTING"
adb shell "ls -laZ $DIR 2>&1" | tr -d '\r' >> "$ART/sp15-cacerts-added.txt"
say "note: effective trust is shown only by the app's behaviour (logcat of the https attempt)"

case "$LISTING" in
  -rw-r--r--*system*system*"$HASH.0") verdict PASS "file present, owner system, mode 644" ;;
  *) verdict FAIL "ENVIRONMENT: file missing or wrong owner/mode: $LISTING" ;;
esac
