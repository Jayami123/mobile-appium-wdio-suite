#!/usr/bin/env bash
# Probe-only. Lists the top-level WebDAV collections for the owner account on both candidate roots, from the runner.
# Writes href names only to probe-output/. The password comes from the environment and is never printed.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/probe-output/webdav"
mkdir -p "$OUT"
for path in remote.php/webdav/ remote.php/dav/files/qa-owner/; do
  name="$(echo "$path" | tr '/' '_')"
  curl -sS --max-time 20 -u "qa-owner:${OWNER_PASSWORD:-}" -X PROPFIND -H "Depth: 1" -o "$OUT/$name.xml" -w "%{http_code}\n" "http://127.0.0.1:8080/$path" > "$OUT/$name.status" 2>&1
  echo "listed $path -> HTTP $(cat "$OUT/$name.status")"
  grep -oE '<d:href>[^<]+</d:href>' "$OUT/$name.xml" 2>/dev/null | sed -E 's#</?d:href>##g' > "$OUT/$name.hrefs.txt"
  echo "hrefs for $path: $(wc -l < "$OUT/$name.hrefs.txt") entries"
done
