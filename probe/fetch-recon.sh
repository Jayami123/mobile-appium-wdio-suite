#!/usr/bin/env bash
# Probe-only. Downloads the two pinned release APKs and checks size and SHA-256 with the same pins as apps/pins.json (PR A).
# Prints asset names and results only, never URLs.
set -euo pipefail
DEST="${RUNNER_TEMP:-/tmp}/p3-apks"
mkdir -p "$DEST"

fetch_one() {
  local url="$1" name="$2" size="$3" sha="$4"
  local path="$DEST/$name"
  if [ ! -f "$path" ]; then
    curl -fsSL --retry 3 -o "$path" "$url"
  fi
  local got_size got_sha
  got_size="$(stat -c %s "$path")"
  got_sha="$(sha256sum "$path" | cut -d' ' -f1)"
  if [ "$got_size" != "$size" ] || [ "$got_sha" != "$sha" ]; then
    echo "fetch-recon: MISMATCH for $name (size=$got_size)"; rm -f "$path"; exit 1
  fi
  echo "fetch-recon: $name verified size=$got_size sha256=$got_sha"
}

fetch_one "https://github.com/nextcloud/android/releases/download/35.1.0/nextcloud-files-generic-350010090.apk" \
  "nextcloud-files-generic-350010090.apk" 108451756 17a458c0ed45240fcee8633f9268af1496b4ffe5e896b9c6a1f9803c3206affe
fetch_one "https://github.com/laurent22/joplin-android/releases/download/android-v3.7.12/joplin-v3.7.12.apk" \
  "joplin-v3.7.12.apk" 177188735 f5cf596d7ffc62b61c7c98d2f2149e3624f4fd283b09e9acb0cca210745ced79
echo "$DEST" > "${RUNNER_TEMP:-/tmp}/p3-apk-dir"
