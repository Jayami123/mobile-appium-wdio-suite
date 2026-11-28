#!/usr/bin/env bash
# Precondition for the Joplin WebDAV target. Creates /remote.php/dav/files/qa-owner/Joplin with MKCOL from the runner.
# Probe rounds 9-11 used this before each sync (201). Whether Joplin needs the root is untested in isolation, so the
# smoke keeps it as a harmless precondition. Prints the HTTP status only. The password is read from the environment.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="$ROOT/artifacts/lane0/precondition"
mkdir -p "$OUT"
code="$(curl -sS --max-time 20 -o /dev/null -w '%{http_code}' -u "qa-owner:${OWNER_PASSWORD:-}" -X MKCOL "http://127.0.0.1:8080/remote.php/dav/files/qa-owner/Joplin/")"
echo "MKCOL /remote.php/dav/files/qa-owner/Joplin/ -> HTTP $code" | tee "$OUT/mkcol-joplin-root.txt"
case "$code" in 201|405) exit 0 ;; *) exit 1 ;; esac
