#!/usr/bin/env bash
# Probe-only. Creates the Joplin sync root on the harness Nextcloud with the owner account (MKCOL), from the runner.
# Prints the HTTP status only. The password comes from the environment (masked) and is never printed.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/probe-output/g2"
mkdir -p "$OUT"
code="$(curl -sS --max-time 20 -o /dev/null -w '%{http_code}' -u "qa-owner:${OWNER_PASSWORD:-}" -X MKCOL "http://127.0.0.1:8080/remote.php/dav/files/qa-owner/Joplin/")"
echo "MKCOL /remote.php/dav/files/qa-owner/Joplin/ -> HTTP $code" | tee "$OUT/mkcol.txt"
